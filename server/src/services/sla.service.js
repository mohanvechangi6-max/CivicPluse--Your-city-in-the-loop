import { SLAPolicy } from '../models/SLAPolicy.js';
import { Category } from '../models/Category.js';
import { Issue } from '../models/Issue.js';
import { Escalation } from '../models/Escalation.js';
import { StatusHistory } from '../models/StatusHistory.js';
import { User } from '../models/User.js';
import { ISSUE_STATUS, ISSUE_PRIORITY, HTTP_STATUS, ROLES, ESCALATION_STATUS } from '../constants/index.js';
import { ApiError } from '../utils/ApiError.js';
import { invalidateAnalyticsCache } from './analytics.service.js';
import { emitPublicAnalyticsUpdated } from '../sockets/index.js';
import logger from '../config/logger.js';

/**
 * Computes SLA deadline date from SLAPolicy matching category & priority
 * @param {string|mongoose.Types.ObjectId} categoryId
 * @param {string} priority
 * @returns {Promise<{ slaDueAt: Date, resolutionTimeHours: number, policy: SLAPolicy|null }>}
 */
export const computeSlaDueAt = async (categoryId, priority = ISSUE_PRIORITY.MEDIUM) => {
  let matchedPolicy = null;

  // 1. Match specific category + priority
  if (categoryId) {
    matchedPolicy = await SLAPolicy.findOne({
      categoryId,
      priority,
      isActive: true,
    });
  }

  // 2. Fallback: Match general priority tier (categoryId is null)
  if (!matchedPolicy) {
    matchedPolicy = await SLAPolicy.findOne({
      categoryId: null,
      priority,
      isActive: true,
    });
  }

  let resolutionTimeHours = matchedPolicy ? matchedPolicy.resolutionTimeHours : null;

  // 3. Fallback: Category default SLA hours
  if (!resolutionTimeHours && categoryId) {
    const category = await Category.findById(categoryId);
    resolutionTimeHours = category?.slaHours || 48;
  }

  // 4. Default fallback: 48 hours
  if (!resolutionTimeHours) {
    resolutionTimeHours = 48;
  }

  const slaDueAt = new Date(Date.now() + resolutionTimeHours * 60 * 60 * 1000);

  return {
    slaDueAt,
    resolutionTimeHours,
    policy: matchedPolicy,
  };
};

/**
 * Returns formatted remaining time string (e.g., '18h 42m' or '-2h 15m')
 */
const formatDuration = (ms) => {
  const isNegative = ms < 0;
  const absMs = Math.abs(ms);
  const totalMinutes = Math.floor(absMs / (1000 * 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const days = Math.floor(hours / 24);

  let formatted = '';
  if (days > 0) {
    formatted = `${days}d ${hours % 24}h ${minutes}m`;
  } else {
    formatted = `${hours}h ${minutes}m`;
  }

  return isNegative ? `-${formatted}` : formatted;
};

/**
 * Returns detailed SLA status for an issue (remaining time, breached flag, percent elapsed)
 * @param {string} issueId
 * @returns {Promise<object>}
 */
export const getIssueSlaStatus = async (issueId, user) => {
  const issue = await Issue.findById(issueId)
    .populate('categoryId', 'name code slaHours')
    .populate('assignedOfficerId', 'name');

  if (!issue) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Issue not found.');
  }

  const isAdmin = user?.role === ROLES.ADMIN;
  const isReporter = issue.reporterId.toString() === user?._id?.toString();
  const isAssignedOfficer = issue.assignedOfficerId?._id?.toString() === user?._id?.toString();
  if (!isAdmin && !isReporter && !isAssignedOfficer) {
    throw new ApiError(HTTP_STATUS.FORBIDDEN, 'You are not allowed to view this issue SLA.');
  }

  const now = new Date();
  const slaDueAt = issue.slaDueAt || new Date(issue.createdAt.getTime() + 48 * 3600 * 1000);
  const remainingMs = slaDueAt.getTime() - now.getTime();
  const isClosed = [ISSUE_STATUS.RESOLVED, ISSUE_STATUS.REJECTED].includes(issue.status);
  const isBreached = remainingMs < 0 && !isClosed;

  // Compute percentage of SLA window consumed
  const totalWindowMs = slaDueAt.getTime() - issue.createdAt.getTime();
  const elapsedMs = now.getTime() - issue.createdAt.getTime();
  const elapsedPercentage = totalWindowMs > 0
    ? Math.min(100, Math.max(0, Math.round((elapsedMs / totalWindowMs) * 100)))
    : 100;

  return {
    issueId: issue._id,
    title: issue.title,
    status: issue.status,
    priority: issue.priority,
    category: issue.categoryId,
    assignedOfficer: issue.assignedOfficerId,
    createdAt: issue.createdAt,
    slaDueAt,
    remainingMilliseconds: isClosed ? 0 : remainingMs,
    remainingFormatted: isClosed ? 'Completed' : formatDuration(remainingMs),
    isBreached,
    isClosed,
    elapsedPercentage,
  };
};

/**
 * Cron task function: Marks breached issues and triggers automated escalation (Step 8 hook)
 * @returns {Promise<{ scannedCount: number, escalatedCount: number }>}
 */
export const checkAndEscalateBreachedIssues = async () => {
  const now = new Date();

  // Find issues that passed SLA due date and are not yet resolved/rejected/escalated
  const breachedIssues = await Issue.find({
    slaDueAt: { $lt: now, $ne: null },
    status: {
      $nin: [
        ISSUE_STATUS.RESOLVED,
        ISSUE_STATUS.REJECTED,
        ISSUE_STATUS.ESCALATED,
      ],
    },
  });

  if (breachedIssues.length === 0) {
    logger.debug('SLA cron check: 0 breached issues found.');
    return { scannedCount: 0, escalatedCount: 0 };
  }

  logger.info(`SLA cron check: Found ${breachedIssues.length} breached issue(s). Triggering escalation...`);

  // Find admin user to attribute system action
  const adminUser = (await User.findOne({ role: ROLES.ADMIN })) || { _id: null };

  let escalatedCount = 0;

  for (const issue of breachedIssues) {
    try {
      const prevStatus = issue.status;
      issue.status = ISSUE_STATUS.ESCALATED;
      await issue.save();

      // Create Escalation entry
      await Escalation.create({
        issueId: issue._id,
        currentLevel: 1,
        reason: `Automated SLA breach: resolution overdue since ${issue.slaDueAt.toISOString()}`,
        status: ESCALATION_STATUS.OVERDUE,
      });

      // Record in StatusHistory
      await StatusHistory.create({
        issueId: issue._id,
        fromStatus: prevStatus,
        toStatus: ISSUE_STATUS.ESCALATED,
        changedBy: adminUser._id || issue.reporterId,
        remarks: `Automated escalation triggered due to SLA breach (Overdue by ${formatDuration(now - issue.slaDueAt)})`,
      });

      escalatedCount++;
      logger.warn(`Issue ${issue._id} marked as ESCALATED due to SLA deadline breach.`);
    } catch (err) {
      logger.error(`Failed to escalate breached issue ${issue._id}: ${err.message}`);
    }
  }

  if (escalatedCount > 0) {
    invalidateAnalyticsCache();
    emitPublicAnalyticsUpdated();
  }

  return {
    scannedCount: breachedIssues.length,
    escalatedCount,
  };
};

export default {
  computeSlaDueAt,
  getIssueSlaStatus,
  checkAndEscalateBreachedIssues,
};
