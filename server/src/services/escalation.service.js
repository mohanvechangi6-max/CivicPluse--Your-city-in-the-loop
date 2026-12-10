/**
 * escalation.service.js
 *
 * Core escalation engine powering both the cron job and manual escalation APIs.
 *
 * ── Cron flow (called by escalationCron.job.js every 15 minutes) ─────────────
 *  1. Fetch all active issues where slaDueAt < now (SLA breached) and status
 *     is not terminal (Resolved / Rejected / Merged).
 *  2. For each breached issue, load EscalationRules ordered by level.
 *  3. Determine which levels SHOULD have fired by now based on
 *     breachAgeHours >= rule.afterHoursBreached.
 *  4. Check which levels have ALREADY been recorded in the Escalation collection.
 *  5. Fire only the NEW levels (skip already-fired ones).
 *  6. For each new level:
 *     a. Optionally reassign the issue (rule.reassignToUserId).
 *     b. Create an Escalation record.
 *     c. Update issue.status to ESCALATED (if not already).
 *     d. Write a StatusHistory entry.
 *     e. Write an AuditLog entry.
 *     f. Notify the target user(s) via dispatchNotification.
 *
 * ── Manual escalation ─────────────────────────────────────────────────────────
 *  • Citizen:  allowed only when issue.slaDueAt < now (SLA already breached)
 *              and the issue is their own. Creates level-1 (or next unfired level)
 *              Escalation with triggeredBy='manual_citizen'.
 *  • Admin:    can force-escalate any active issue at any time.
 *              Creates next-unfired level Escalation with triggeredBy='manual_admin'.
 */

import mongoose from 'mongoose';
import { Issue } from '../models/Issue.js';
import { Escalation } from '../models/Escalation.js';
import { EscalationRule } from '../models/EscalationRule.js';
import { StatusHistory } from '../models/StatusHistory.js';
import { AuditLog } from '../models/AuditLog.js';
import { User } from '../models/User.js';
import {
  ISSUE_STATUS,
  HTTP_STATUS,
  ROLES,
  NOTIFICATION_TYPE,
  ESCALATION_STATUS,
} from '../constants/index.js';
import { ApiError } from '../utils/ApiError.js';
import { dispatchNotification } from './notification.service.js';
import { invalidateAnalyticsCache } from './analytics.service.js';
import { emitPublicAnalyticsUpdated } from '../sockets/index.js';
import logger from '../config/logger.js';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Hours between two Date objects (positive if date2 > date1) */
const hoursBetween = (date1, date2) =>
  (date2.getTime() - date1.getTime()) / (1000 * 60 * 60);

const formatHours = (h) => {
  const abs = Math.abs(h);
  const days = Math.floor(abs / 24);
  const hrs = Math.floor(abs % 24);
  const mins = Math.round((abs - Math.floor(abs)) * 60);
  return days > 0
    ? `${days}d ${hrs}h ${mins}m`
    : `${hrs}h ${mins}m`;
};

/** Write an AuditLog entry (fire-and-forget, never throws) */
const auditLog = async (action, resourceId, actorId, before, after) => {
  try {
    await AuditLog.create({
      userId: actorId,
      action,
      resource: 'Issue',
      resourceId,
      changes: { before, after },
    });
  } catch (err) {
    logger.warn(`AuditLog write failed: ${err.message}`);
  }
};

/**
 * Resolve EscalationRules for a given issue.
 * Prefers category-specific rules, falls back to department-level rules.
 * Returns sorted ascending by level.
 */
const resolveRulesForIssue = async (issue) => {
  // Try category-specific rules first
  let rules = await EscalationRule.find({
    departmentId: issue.departmentId,
    categoryId: issue.categoryId,
    isActive: true,
  }).sort({ level: 1 });

  // Fallback: department-level rules (categoryId = null)
  if (rules.length === 0) {
    rules = await EscalationRule.find({
      departmentId: issue.departmentId,
      categoryId: null,
      isActive: true,
    }).sort({ level: 1 });
  }

  return rules;
};

/**
 * Collect already-fired level numbers for an issue.
 * @returns {Set<number>}
 */
const getFiredLevels = async (issueId) => {
  const fired = await Escalation.find({ issueId }).select('currentLevel');
  return new Set(fired.map((e) => e.currentLevel));
};

/**
 * Resolve the target user(s) for a given rule.
 * Returns { primaryUser, broadcastUsers } where primaryUser is the main recipient.
 *
 * @param {EscalationRule} rule
 * @returns {Promise<{ primaryUser: User|null, broadcastUsers: User[] }>}
 */
const resolveTargetUsers = async (rule) => {
  if (rule.escalateToUserId) {
    const user = await User.findById(rule.escalateToUserId).select(
      'name email role notificationPrefs deviceTokens'
    );
    return { primaryUser: user, broadcastUsers: user ? [user] : [] };
  }

  // Broadcast to all active users with the target role
  const users = await User.find({
    role: rule.escalateToRole,
    isActive: true,
  }).select('name email role notificationPrefs deviceTokens');

  return { primaryUser: users[0] || null, broadcastUsers: users };
};

// ─── Core level-fire function ─────────────────────────────────────────────────

/**
 * Fire a single escalation level for an issue.
 *
 * @param {object} issue      - Mongoose Issue document (may be mutated)
 * @param {object} rule       - Matching EscalationRule document (or null for manual)
 * @param {number} level      - Level number to fire
 * @param {string} reason     - Human-readable escalation reason
 * @param {string} triggeredBy- 'cron' | 'manual_citizen' | 'manual_admin'
 * @param {string|null} actorId - User ID initiating the action (null for cron)
 * @returns {Promise<Escalation>}
 */
const fireEscalationLevel = async (issue, rule, level, reason, triggeredBy, actorId) => {
  const previousStatus = issue.status;
  const previousAssignedOfficerId = issue.assignedOfficerId?._id || issue.assignedOfficerId || null;

  // ── Resolve target users ────────────────────────────────────────────────
  let primaryUser = null;
  let broadcastUsers = [];

  if (rule) {
    ({ primaryUser, broadcastUsers } = await resolveTargetUsers(rule));
  } else {
    // No rule (manual admin without matched rule) — notify all admins
    broadcastUsers = await User.find({ role: ROLES.ADMIN, isActive: true }).select(
      'name email role notificationPrefs deviceTokens'
    );
    primaryUser = broadcastUsers[0] || null;
  }

  // ── Optional reassignment ────────────────────────────────────────────────
  let reassignedTo = null;
  if (rule?.reassignToUserId) {
    reassignedTo = rule.reassignToUserId;
    issue.assignedOfficerId = reassignedTo;
  }

  // ── Update issue status to ESCALATED ─────────────────────────────────────
  if (issue.status !== ISSUE_STATUS.ESCALATED) {
    issue.status = ISSUE_STATUS.ESCALATED;
  }
  await issue.save();

  // ── Create Escalation record ──────────────────────────────────────────────
  const escalation = await Escalation.create({
    issueId: issue._id,
    escalationRuleId: rule?._id || null,
    currentLevel: level,
    reason,
    triggeredBy,
    triggeredByUserId: actorId || null,
    escalatedTo: primaryUser?._id || null,
    notifiedUserIds: broadcastUsers.map((u) => u._id),
    levelSnapshot: rule
      ? {
          level: rule.level,
          afterHoursBreached: rule.afterHoursBreached,
          escalateToRole: rule.escalateToRole,
          escalateToUserId: rule.escalateToUserId || null,
          reassignToUserId: rule.reassignToUserId || null,
        }
      : {},
    status: ESCALATION_STATUS.OVERDUE,
  });

  // ── StatusHistory entry ───────────────────────────────────────────────────
  await StatusHistory.create({
    issueId: issue._id,
    fromStatus: previousStatus,
    toStatus: ISSUE_STATUS.ESCALATED,
    changedBy: actorId || issue.reporterId,
    remarks: reason,
  });
  invalidateAnalyticsCache();
  emitPublicAnalyticsUpdated();

  // ── AuditLog entry ────────────────────────────────────────────────────────
  await auditLog(
    `ESCALATION_LEVEL_${level}_FIRED`,
    issue._id,
    actorId,
    { status: previousStatus, assignedOfficerId: previousAssignedOfficerId },
    {
      status: ISSUE_STATUS.ESCALATED,
      escalationLevel: level,
      escalatedTo: primaryUser?._id,
      reassignedTo,
    }
  );

  // ── Notify all target users ───────────────────────────────────────────────
  const notifTitle = `⚠️ Issue Escalated — Level ${level}`;
  const notifMessage =
    `Issue "${issue.title}" has been escalated to Level ${level}. ` +
    reason +
    (reassignedTo ? ' The issue has been reassigned to you.' : '');

  for (const targetUser of broadcastUsers) {
    await dispatchNotification({
      userId: targetUser._id,
      title: notifTitle,
      message: notifMessage,
      type: NOTIFICATION_TYPE.ESCALATION,
      entityType: 'Issue',
      entityId: issue._id,
      emailContext: {
        issue,
        fromStatus: previousStatus,
        toStatus: ISSUE_STATUS.ESCALATED,
        remarks: reason,
      },
    });
  }

  // ── Notify the issue reporter ─────────────────────────────────────────────
  if (issue.reporterId) {
    const reporterId =
      issue.reporterId._id ? issue.reporterId._id : issue.reporterId;

    await dispatchNotification({
      userId: reporterId,
      title: 'Your issue has been escalated',
      message: `Your civic issue "${issue.title}" has been escalated (Level ${level}) for faster resolution. ${reason}`,
      type: NOTIFICATION_TYPE.ESCALATION,
      entityType: 'Issue',
      entityId: issue._id,
      emailContext: {
        issue,
        fromStatus: previousStatus,
        toStatus: ISSUE_STATUS.ESCALATED,
        remarks: `Level ${level} escalation: ${reason}`,
      },
    });
  }

  logger.warn(
    `Escalation Level ${level} fired: issue=${issue._id} | ` +
    `trigger=${triggeredBy} | notified=${broadcastUsers.length} user(s) | ` +
    `reassigned=${reassignedTo || 'none'}`
  );

  return escalation;
};

// ─── Cron engine ──────────────────────────────────────────────────────────────

/**
 * Called by the escalation cron job.
 * Scans all SLA-breached issues and fires any overdue escalation levels.
 *
 * @returns {Promise<{ scannedCount, issueLevelsEvaluated, levelsActuallyFired }>}
 */
export const runEscalationCron = async () => {
  const now = new Date();

  // Only look at open, breached issues
  const breachedIssues = await Issue.find({
    slaDueAt: { $lt: now, $ne: null },
    status: {
      $nin: [ISSUE_STATUS.RESOLVED, ISSUE_STATUS.REJECTED, ISSUE_STATUS.MERGED],
    },
  }).select(
    '_id title status priority departmentId categoryId reporterId assignedOfficerId slaDueAt createdAt'
  );

  if (breachedIssues.length === 0) {
    logger.debug('Escalation cron: 0 breached issues found.');
    return { scannedCount: 0, issueLevelsEvaluated: 0, levelsActuallyFired: 0 };
  }

  logger.info(`Escalation cron: ${breachedIssues.length} breached issue(s) to evaluate.`);

  let issueLevelsEvaluated = 0;
  let levelsActuallyFired = 0;

  for (const issue of breachedIssues) {
    try {
      const rules = await resolveRulesForIssue(issue);
      if (rules.length === 0) {
        // No configured rules → basic level-1 escalation (first-time only)
        const firedLevels = await getFiredLevels(issue._id);
        if (!firedLevels.has(1)) {
          const breachAgeHours = hoursBetween(issue.slaDueAt, now);
          const reason =
            `Automated SLA breach: overdue by ${formatHours(breachAgeHours)} ` +
            `(SLA deadline was ${issue.slaDueAt.toISOString()}).`;
          await fireEscalationLevel(issue, null, 1, reason, 'cron', null);
          levelsActuallyFired++;
        }
        continue;
      }

      const firedLevels = await getFiredLevels(issue._id);
      const breachAgeHours = hoursBetween(issue.slaDueAt, now);

      for (const rule of rules) {
        issueLevelsEvaluated++;

        // Skip if this level has already fired
        if (firedLevels.has(rule.level)) continue;

        // Skip if not enough time has passed since the breach
        if (breachAgeHours < rule.afterHoursBreached) continue;

        const reason =
          `Automated escalation Level ${rule.level}: issue overdue by ` +
          `${formatHours(breachAgeHours)} (threshold: ${rule.afterHoursBreached}h after SLA breach).`;

        await fireEscalationLevel(issue, rule, rule.level, reason, 'cron', null);
        firedLevels.add(rule.level); // Update local set to avoid double-firing within the same tick
        levelsActuallyFired++;
      }
    } catch (err) {
      logger.error(`Escalation cron failed for issue ${issue._id}: ${err.message}`);
    }
  }

  return {
    scannedCount: breachedIssues.length,
    issueLevelsEvaluated,
    levelsActuallyFired,
  };
};

// ─── Manual escalation (citizen + admin) ─────────────────────────────────────

/**
 * Manually escalate an issue.
 *
 * Citizens: can escalate their own issues ONLY after SLA breach.
 *           Always fires the next unfired level (defaulting to 1).
 * Admins:   can escalate any active issue at any time, supplying an optional
 *           targetUserId to override the rule's default target.
 *
 * @param {string}      issueId      - Issue ObjectId
 * @param {object}      body         - { reason?, targetUserId? }
 * @param {object}      requestor    - req.user
 * @returns {Promise<{ escalation, issue }>}
 */
export const manualEscalate = async (issueId, body, requestor) => {
  if (!mongoose.Types.ObjectId.isValid(issueId)) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid Issue ID format.');
  }

  const issue = await Issue.findById(issueId).populate(
    'reporterId',
    'name email notificationPrefs deviceTokens'
  );

  if (!issue) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Civic issue not found.');
  }

  const NON_ESCALATABLE = [
    ISSUE_STATUS.RESOLVED,
    ISSUE_STATUS.REJECTED,
    ISSUE_STATUS.MERGED,
  ];
  if (NON_ESCALATABLE.includes(issue.status)) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      `Cannot escalate an issue with status '${issue.status}'.`
    );
  }

  const now = new Date();
  const triggeredBy =
    requestor.role === ROLES.CITIZEN ? 'manual_citizen' : 'manual_admin';

  // ── Citizen guard ─────────────────────────────────────────────────────────
  if (requestor.role === ROLES.CITIZEN) {
    // Must own the issue
    if (issue.reporterId._id.toString() !== requestor._id.toString()) {
      throw new ApiError(
        HTTP_STATUS.FORBIDDEN,
        'You can only escalate issues reported by yourself.'
      );
    }
    // SLA must already be breached
    if (!issue.slaDueAt || issue.slaDueAt > now) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        'You can only manually escalate an issue after its SLA deadline has been breached.'
      );
    }
  }

  // ── Determine next level to fire ─────────────────────────────────────────
  const firedLevels = await getFiredLevels(issue._id);
  const maxFired = firedLevels.size > 0 ? Math.max(...firedLevels) : 0;
  const nextLevel = maxFired + 1;

  // ── Resolve applicable rule for the next level ────────────────────────────
  const rules = await resolveRulesForIssue(issue);
  const matchedRule = rules.find((r) => r.level === nextLevel) || null;

  // Override escalateToUserId if admin explicitly supplies one
  if (matchedRule && body.targetUserId && requestor.role === ROLES.ADMIN) {
    matchedRule.escalateToUserId = body.targetUserId;
  }

  const breachAgeHours = issue.slaDueAt
    ? Math.max(0, hoursBetween(issue.slaDueAt, now))
    : 0;

  const reason =
    body.reason ||
    (requestor.role === ROLES.CITIZEN
      ? `Manual escalation by citizen ${requestor.name}. ` +
        (breachAgeHours > 0
          ? `Issue is overdue by ${formatHours(breachAgeHours)}.`
          : 'Issue is unresolved.')
      : `Manual escalation by admin ${requestor.name}.`);

  const escalation = await fireEscalationLevel(
    issue,
    matchedRule,
    nextLevel,
    reason,
    triggeredBy,
    requestor._id
  );

  const updatedIssue = await Issue.findById(issue._id)
    .populate('categoryId', 'name code')
    .populate('reporterId', 'name email')
    .populate('assignedOfficerId', 'name email');

  return { escalation, issue: updatedIssue };
};

// ─── List escalations ─────────────────────────────────────────────────────────

/**
 * List escalation records for an issue (or system-wide for admins).
 *
 * @param {string}  issueId  - If provided, filter to this issue
 * @param {object}  options  - { page, limit }
 * @param {object}  requestor
 * @returns {Promise<{ escalations, meta }>}
 */
export const listEscalations = async (issueId, { page = 1, limit = 20 } = {}, requestor) => {
  const pageNum = Math.max(1, parseInt(page, 10));
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10)));
  const skip = (pageNum - 1) * limitNum;

  const filter = {};
  if (issueId) {
    if (!mongoose.Types.ObjectId.isValid(issueId)) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid Issue ID format.');
    }
    filter.issueId = issueId;
    if (requestor?.role === ROLES.CITIZEN) {
      const issue = await Issue.findById(issueId).select('reporterId');
      if (!issue) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Civic issue not found.');
      if (issue.reporterId.toString() !== requestor._id.toString()) {
        throw new ApiError(HTTP_STATUS.FORBIDDEN, 'You can only view escalations for your own issues.');
      }
    }
  } else if (requestor?.role !== ROLES.ADMIN) {
    throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Only admins can view all escalations.');
  }

  const [escalations, total] = await Promise.all([
    Escalation.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum)
      .populate('issueId', 'title status priority slaDueAt')
      .populate('escalationRuleId', 'name level afterHoursBreached')
      .populate('escalatedTo', 'name email role')
      .populate('triggeredByUserId', 'name email role'),
    Escalation.countDocuments(filter),
  ]);

  return {
    escalations,
    meta: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum),
      hasMore: pageNum < Math.ceil(total / limitNum),
    },
  };
};

export default {
  runEscalationCron,
  manualEscalate,
  listEscalations,
};
