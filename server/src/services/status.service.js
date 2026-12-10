/**
 * status.service.js
 *
 * Officer-only status transition logic for civic issues.
 *
 * Enforces:
 *  ─ Valid transition map (Reported → Acknowledged → Assigned → InProgress → Resolved / Rejected / Escalated)
 *  ─ Officer/Admin role gate
 *  ─ Resolution proof: at least one photo required when transitioning to Resolved
 *  ─ Writes a StatusHistory record per change
 *  ─ Dispatches notifications to both the reporter and (if assigned) the officer
 */

import mongoose from 'mongoose';
import { Issue } from '../models/Issue.js';
import { StatusHistory } from '../models/StatusHistory.js';
import { AuditLog } from '../models/AuditLog.js';
import { ISSUE_STATUS, HTTP_STATUS, ROLES, NOTIFICATION_TYPE } from '../constants/index.js';
import { ApiError } from '../utils/ApiError.js';
import { uploadBufferToCloudinary } from '../config/cloudinary.js';
import { dispatchNotification } from './notification.service.js';
import { invalidateAnalyticsCache } from './analytics.service.js';
import { emitPublicAnalyticsUpdated } from '../sockets/index.js';
import logger from '../config/logger.js';

// ─── Valid transition map ────────────────────────────────────────────────────
//
// Key   = current (fromStatus)
// Value = array of statuses the officer is allowed to move to
//
// Diagram:
//  Reported ──► Acknowledged ──► Assigned ──► InProgress ──► Resolved
//                    │                │             │
//                    ▼                ▼             ▼
//                 Rejected        Rejected       Rejected
//                                 Escalated      Escalated
//
// Additional shortcuts allowed by business rules (admin emergency use):
//  Any status → Escalated    (officer sees fit)
//  Any status → Merged       (officer merges duplicate)
//
export const VALID_TRANSITIONS = Object.freeze({
  [ISSUE_STATUS.REPORTED]: [
    ISSUE_STATUS.ACKNOWLEDGED,
    ISSUE_STATUS.REJECTED,
    ISSUE_STATUS.MERGED,
  ],
  [ISSUE_STATUS.ACKNOWLEDGED]: [
    ISSUE_STATUS.ASSIGNED,
    ISSUE_STATUS.REJECTED,
    ISSUE_STATUS.ESCALATED,
    ISSUE_STATUS.MERGED,
  ],
  [ISSUE_STATUS.ASSIGNED]: [
    ISSUE_STATUS.IN_PROGRESS,
    ISSUE_STATUS.REJECTED,
    ISSUE_STATUS.ESCALATED,
    ISSUE_STATUS.MERGED,
  ],
  [ISSUE_STATUS.IN_PROGRESS]: [
    ISSUE_STATUS.RESOLVED,
    ISSUE_STATUS.REJECTED,
    ISSUE_STATUS.ESCALATED,
    ISSUE_STATUS.MERGED,
  ],
  [ISSUE_STATUS.ESCALATED]: [
    ISSUE_STATUS.IN_PROGRESS,
    ISSUE_STATUS.RESOLVED,
    ISSUE_STATUS.REJECTED,
  ],
  // Terminal states – no further transitions allowed
  [ISSUE_STATUS.RESOLVED]: [],
  [ISSUE_STATUS.REJECTED]: [],
  [ISSUE_STATUS.MERGED]: [],
});

/**
 * Check whether a transition from `from` to `to` is permitted.
 *
 * @param {string} from - Current status
 * @param {string} to   - Requested status
 * @returns {boolean}
 */
export const isValidTransition = (from, to) => {
  const allowed = VALID_TRANSITIONS[from];
  return Array.isArray(allowed) && allowed.includes(to);
};

// ─── Notification helpers ────────────────────────────────────────────────────

const statusLabel = (status) => {
  const labels = {
    [ISSUE_STATUS.REPORTED]: 'Reported',
    [ISSUE_STATUS.ACKNOWLEDGED]: 'Acknowledged',
    [ISSUE_STATUS.ASSIGNED]: 'Assigned',
    [ISSUE_STATUS.IN_PROGRESS]: 'In Progress',
    [ISSUE_STATUS.RESOLVED]: 'Resolved',
    [ISSUE_STATUS.REJECTED]: 'Rejected',
    [ISSUE_STATUS.MERGED]: 'Merged',
    [ISSUE_STATUS.ESCALATED]: 'Escalated',
  };
  return labels[status] || status;
};

// ─── Core status-patch service ────────────────────────────────────────────────

/**
 * Patch the status of a civic issue.
 *
 * @param {string}                          issueId   - Issue MongoDB ObjectId
 * @param {object}                          body      - Request body
 * @param {string}                          body.status   - Target status
 * @param {string}                          [body.remarks] - Officer remarks
 * @param {Express.Multer.File[]}           [files]   - Uploaded evidence photos (required for Resolved)
 * @param {object}                          officer   - Authenticated user (must be OFFICER or ADMIN)
 * @returns {Promise<{issue, historyEntry}>}
 */
export const patchIssueStatus = async (issueId, body, files = [], officer) => {
  // ── 1. Role gate ─────────────────────────────────────────────────────────
  if (officer.role !== ROLES.OFFICER && officer.role !== ROLES.ADMIN) {
    throw new ApiError(
      HTTP_STATUS.FORBIDDEN,
      'Only officers and administrators can change issue status.'
    );
  }

  // ── 2. Validate ObjectId & fetch issue ───────────────────────────────────
  if (!mongoose.Types.ObjectId.isValid(issueId)) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid Issue ID format.');
  }

  const issue = await Issue.findById(issueId)
    .populate('reporterId', 'name email notificationPrefs deviceTokens')
    .populate('assignedOfficerId', 'name email notificationPrefs deviceTokens');

  if (!issue) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Civic issue not found.');
  }

  if (officer.role === ROLES.OFFICER && issue.assignedOfficerId?._id?.toString() !== officer._id.toString()) {
    throw new ApiError(HTTP_STATUS.FORBIDDEN, 'You can only update issues assigned to you.');
  }

  const { status: toStatus, remarks = '' } = body;
  const fromStatus = issue.status;

  // ── 3. Validate transition ───────────────────────────────────────────────
  if (!isValidTransition(fromStatus, toStatus)) {
    const allowed = (VALID_TRANSITIONS[fromStatus] || []).join(', ') || 'none';
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      `Invalid status transition: '${fromStatus}' → '${toStatus}'. ` +
        `Allowed next statuses from '${fromStatus}': [${allowed}].`
    );
  }

  // ── 4. Resolution proof: at least one photo required ────────────────────
  if (toStatus === ISSUE_STATUS.RESOLVED) {
    if (!files || files.length === 0) {
      throw new ApiError(
        HTTP_STATUS.UNPROCESSABLE_ENTITY,
        'Resolution proof required: please attach at least one evidence photo when marking an issue as Resolved.'
      );
    }
  }

  // ── 5. Upload evidence photos to Cloudinary ──────────────────────────────
  const evidencePhotos = [];
  if (files && files.length > 0) {
    for (const file of files) {
      try {
        const uploadResult = await uploadBufferToCloudinary(
          file.buffer,
          file.originalname,
          'evidence'
        );
        evidencePhotos.push({
          url: uploadResult.url,
          publicId: uploadResult.publicId,
          caption: remarks || '',
          uploadedAt: new Date(),
        });
      } catch (uploadErr) {
        logger.error(`Evidence photo upload failed: ${uploadErr.message}`);
        throw new ApiError(
          HTTP_STATUS.INTERNAL_SERVER_ERROR,
          `Failed to upload evidence photo: ${uploadErr.message}`
        );
      }
    }
  }

  // ── 6. Apply status change ────────────────────────────────────────────────
  issue.status = toStatus;

  if (toStatus === ISSUE_STATUS.RESOLVED) {
    issue.resolvedAt = new Date();
  }

  // If transitioning to Assigned and no officer is set yet, assign the acting officer
  if (toStatus === ISSUE_STATUS.ASSIGNED && !issue.assignedOfficerId) {
    issue.assignedOfficerId = officer._id;
  }

  await issue.save();

  // ── 7. Write StatusHistory ────────────────────────────────────────────────
  const historyEntry = await StatusHistory.create({
    issueId: issue._id,
    fromStatus,
    toStatus,
    changedBy: officer._id,
    remarks,
    evidencePhotos,
  });
  invalidateAnalyticsCache();
  emitPublicAnalyticsUpdated();

  if (officer.role === ROLES.ADMIN) {
    await AuditLog.create({ userId: officer._id, action: 'ADMIN_ISSUE_STATUS_UPDATE', resource: 'Issue', resourceId: issue._id, changes: { before: { status: fromStatus }, after: { status: toStatus, remarks } } });
  }

  // ── 8. Dispatch notifications ─────────────────────────────────────────────
  const notificationTitle = `Issue ${statusLabel(toStatus)}`;
  const notificationMessage =
    `Your civic issue "${issue.title}" has been updated from ` +
    `${statusLabel(fromStatus)} to ${statusLabel(toStatus)}.` +
    (remarks ? ` Officer note: "${remarks}"` : '');

  const emailContext = {
    issue,
    fromStatus,
    toStatus,
    remarks,
  };

  // Notify the reporter
  if (issue.reporterId) {
    await dispatchNotification({
      userId: issue.reporterId._id,
      title: notificationTitle,
      message: notificationMessage,
      type: NOTIFICATION_TYPE.STATUS_UPDATE,
      entityType: 'Issue',
      entityId: issue._id,
      emailContext,
    });
  }

  // Notify the assigned officer (if different from the acting officer)
  if (
    issue.assignedOfficerId &&
    issue.assignedOfficerId._id?.toString() !== officer._id.toString()
  ) {
    await dispatchNotification({
      userId: issue.assignedOfficerId._id,
      title: `[Assignment] Issue status changed to ${statusLabel(toStatus)}`,
      message: `Issue "${issue.title}" (assigned to you) was updated to ${statusLabel(toStatus)} by ${officer.name}.`,
      type: NOTIFICATION_TYPE.STATUS_UPDATE,
      entityType: 'Issue',
      entityId: issue._id,
      // No email template for internal officer-to-officer notification
    });
  }

  // ── 9. Return enriched result ─────────────────────────────────────────────
  const populatedIssue = await Issue.findById(issue._id)
    .populate('categoryId', 'name code icon slaHours')
    .populate('wardId', 'name wardNumber zone')
    .populate('departmentId', 'name code')
    .populate('reporterId', 'name email phone avatar')
    .populate('assignedOfficerId', 'name email phone');

  logger.info(
    `Issue ${issueId} status changed: ${fromStatus} → ${toStatus} by officer ${officer._id}`
  );

  return { issue: populatedIssue, historyEntry };
};

export default {
  VALID_TRANSITIONS,
  isValidTransition,
  patchIssueStatus,
};
