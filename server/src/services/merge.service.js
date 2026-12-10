/**
 * merge.service.js
 *
 * Officer-only issue merge logic.
 *
 * Merge contract:
 *  1. Officer selects a child issue and a parent issue.
 *  2. Validates both exist, are active, and are not the same document.
 *  3. Sets child.parentIssueId = parentIssueId.
 *  4. Sets child.status = MERGED (writes a StatusHistory entry).
 *  5. Atomically moves child's upvoteCount to parent ($inc / $max).
 *     - Resets child.upvoteCount to 0.
 *     - Transfers all Upvote documents from child → parent
 *       (honours the unique index; skipped if user has already upvoted the parent).
 *  6. Dispatches a notification to the child issue's reporter.
 *  7. Returns { child, parent }.
 */

import mongoose from 'mongoose';
import { Issue } from '../models/Issue.js';
import { Upvote } from '../models/Upvote.js';
import { StatusHistory } from '../models/StatusHistory.js';
import { AuditLog } from '../models/AuditLog.js';
import { ISSUE_STATUS, HTTP_STATUS, ROLES, NOTIFICATION_TYPE } from '../constants/index.js';
import { ApiError } from '../utils/ApiError.js';
import { dispatchNotification } from './notification.service.js';
import { invalidateAnalyticsCache } from './analytics.service.js';
import { emitPublicAnalyticsUpdated } from '../sockets/index.js';
import logger from '../config/logger.js';

// Statuses from which an issue can be merged
const MERGEABLE_STATUSES = [
  ISSUE_STATUS.REPORTED,
  ISSUE_STATUS.ACKNOWLEDGED,
  ISSUE_STATUS.ASSIGNED,
  ISSUE_STATUS.IN_PROGRESS,
  ISSUE_STATUS.ESCALATED,
];

/**
 * Merge childIssueId into parentIssueId.
 *
 * @param {string} childIssueId   - Issue to be marked Merged (subordinate)
 * @param {string} parentIssueId  - Issue that absorbs the child's upvotes
 * @param {string} [remarks]      - Officer notes for the StatusHistory entry
 * @param {object} officer        - Authenticated user (OFFICER or ADMIN required)
 * @returns {Promise<{ child: object, parent: object }>}
 */
export const mergeIssues = async (childIssueId, parentIssueId, remarks = '', officer) => {
  // ── 1. Role gate ─────────────────────────────────────────────────────────
  if (officer.role !== ROLES.OFFICER && officer.role !== ROLES.ADMIN) {
    throw new ApiError(
      HTTP_STATUS.FORBIDDEN,
      'Only officers and administrators can merge issues.'
    );
  }

  // ── 2. Validate IDs ───────────────────────────────────────────────────────
  if (
    !mongoose.Types.ObjectId.isValid(childIssueId) ||
    !mongoose.Types.ObjectId.isValid(parentIssueId)
  ) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid Issue ID format.');
  }

  if (childIssueId === parentIssueId) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'An issue cannot be merged with itself.');
  }

  // ── 3. Fetch both issues ──────────────────────────────────────────────────
  const [childIssue, parentIssue] = await Promise.all([
    Issue.findById(childIssueId).populate('reporterId', 'name email notificationPrefs deviceTokens'),
    Issue.findById(parentIssueId),
  ]);

  if (!childIssue) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, `Child issue '${childIssueId}' not found.`);
  }
  if (!parentIssue) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, `Parent issue '${parentIssueId}' not found.`);
  }

  // ── 4. State guards ───────────────────────────────────────────────────────
  if (!MERGEABLE_STATUSES.includes(childIssue.status)) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      `Child issue cannot be merged: status '${childIssue.status}' is terminal.`
    );
  }

  if (parentIssue.status === ISSUE_STATUS.REJECTED || parentIssue.status === ISSUE_STATUS.MERGED) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      `Parent issue has terminal status '${parentIssue.status}' and cannot receive a merge.`
    );
  }

  // Guard against merging a parent into its own child (circular reference)
  if (parentIssue.parentIssueId?.toString() === childIssueId) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      'Circular merge detected: the target parent is already a child of the source issue.'
    );
  }

  // ── 5. Capture child state before mutation ────────────────────────────────
  const previousChildStatus = childIssue.status;
  const previousParentIssueId = childIssue.parentIssueId || null;
  const childUpvotes = childIssue.upvoteCount || 0;

  // ── 6. Set parentIssueId + MERGED status on child ────────────────────────
  childIssue.parentIssueId = parentIssue._id;
  childIssue.status = ISSUE_STATUS.MERGED;
  childIssue.upvoteCount = 0;
  await childIssue.save();
  invalidateAnalyticsCache();

  // ── 7. Write StatusHistory for the child ─────────────────────────────────
  await StatusHistory.create({
    issueId: childIssue._id,
    fromStatus: previousChildStatus,
    toStatus: ISSUE_STATUS.MERGED,
    changedBy: officer._id,
    remarks: remarks || `Merged into issue ${parentIssueId} by ${officer.name}`,
  });
  emitPublicAnalyticsUpdated();

  if (officer.role === ROLES.ADMIN) {
    await AuditLog.create({ userId: officer._id, action: 'ADMIN_ISSUE_MERGE', resource: 'Issue', resourceId: childIssue._id, changes: { before: { status: previousChildStatus, parentIssueId: previousParentIssueId }, after: { status: ISSUE_STATUS.MERGED, parentIssueId: parentIssue._id } } });
  }

  // ── 8. Transfer Upvote documents & update parent upvoteCount ─────────────
  // Fetch all upvote user IDs from the child
  const childUpvoteDocs = await Upvote.find({ issueId: childIssue._id }).select('userId');
  const childVoterIds = childUpvoteDocs.map((u) => u.userId);

  // Remove all upvotes from child
  await Upvote.deleteMany({ issueId: childIssue._id });

  // Upsert parent upvotes for each voter who hasn't already upvoted the parent
  // We use insertMany with ordered:false to skip duplicate-key violations silently
  let transferredCount = 0;
  if (childVoterIds.length > 0) {
    const parentUpvoteOps = childVoterIds.map((userId) => ({
      issueId: parentIssue._id,
      userId,
    }));

    try {
      const insertResult = await Upvote.insertMany(parentUpvoteOps, {
        ordered: false,    // don't abort on first duplicate-key error
        rawResult: true,
      });
      transferredCount = insertResult.insertedCount ?? 0;
    } catch (bulkErr) {
      // BulkWriteError: some docs were skipped because of unique index – that's fine
      if (bulkErr.code === 11000 || bulkErr.name === 'BulkWriteError') {
        transferredCount = bulkErr.result?.nInserted ?? 0;
        logger.debug(
          `Merge upvote transfer: ${transferredCount}/${childVoterIds.length} inserted ` +
          `(${childVoterIds.length - transferredCount} already upvoted parent)`
        );
      } else {
        throw bulkErr;
      }
    }

    // Atomically increment parent upvoteCount by the number actually transferred
    if (transferredCount > 0) {
      await Issue.findByIdAndUpdate(parentIssue._id, {
        $inc: { upvoteCount: transferredCount },
      });
    }
  }

  // ── 9. Notify the child issue's reporter ─────────────────────────────────
  if (childIssue.reporterId) {
    await dispatchNotification({
      userId: childIssue.reporterId._id ?? childIssue.reporterId,
      title: 'Your issue has been merged',
      message:
        `Your civic issue "${childIssue.title}" has been merged into another related issue. ` +
        `Your ${childUpvotes > 0 ? childUpvotes + ' upvote(s) have' : 'issue has'} been ` +
        `transferred to the parent issue. ` +
        (remarks ? `Officer note: "${remarks}"` : ''),
      type: NOTIFICATION_TYPE.STATUS_UPDATE,
      entityType: 'Issue',
      entityId: parentIssue._id,
      emailContext: {
        issue: childIssue,
        fromStatus: previousChildStatus,
        toStatus: ISSUE_STATUS.MERGED,
        remarks: remarks || `Merged into issue #${parentIssueId}`,
      },
    });
  }

  // ── 10. Return enriched documents ─────────────────────────────────────────
  const [updatedChild, updatedParent] = await Promise.all([
    Issue.findById(childIssue._id)
      .populate('categoryId', 'name code')
      .populate('reporterId', 'name email')
      .populate('parentIssueId', 'title status upvoteCount'),
    Issue.findById(parentIssue._id)
      .populate('categoryId', 'name code')
      .populate('reporterId', 'name email'),
  ]);

  logger.info(
    `Issue merge: child=${childIssueId} → parent=${parentIssueId} | ` +
    `transferred ${transferredCount}/${childVoterIds.length} upvotes | officer=${officer._id}`
  );

  return {
    child: updatedChild,
    parent: updatedParent,
    transferredUpvotes: transferredCount,
  };
};

export default { mergeIssues };
