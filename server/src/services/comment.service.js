/**
 * comment.service.js
 *
 * CRUD operations for issue comments.
 *
 * Rules:
 *  - Any authenticated user (citizen OR officer) may post a public comment.
 *  - Only OFFICER / ADMIN may post an internal (isInternal: true) note.
 *  - Citizens reading comments only see public ones (isInternal: false).
 *  - Officers / Admins see all comments.
 *  - Optional photo attachments (up to 3) uploaded via Cloudinary.
 *  - A notification is dispatched to the issue reporter on every new public comment
 *    (officer comments to the reporter; reporter's own comments don't self-notify).
 */

import mongoose from 'mongoose';
import { Comment } from '../models/Comment.js';
import { AuditLog } from '../models/AuditLog.js';
import { Issue } from '../models/Issue.js';
import { HTTP_STATUS, ROLES, NOTIFICATION_TYPE } from '../constants/index.js';
import { ApiError } from '../utils/ApiError.js';
import { uploadBufferToCloudinary } from '../config/cloudinary.js';
import { dispatchNotification } from './notification.service.js';
import logger from '../config/logger.js';

// ─── Create comment ───────────────────────────────────────────────────────────

/**
 * Add a comment (and optional photo attachments) to a civic issue.
 *
 * @param {string}                  issueId  - Issue ObjectId
 * @param {object}                  body     - { content, isInternal? }
 * @param {Express.Multer.File[]}   files    - Uploaded attachment buffers
 * @param {object}                  author   - req.user
 * @returns {Promise<Comment>}
 */
export const createComment = async (issueId, body, files = [], author) => {
  if (!mongoose.Types.ObjectId.isValid(issueId)) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid Issue ID format.');
  }

  const issue = await Issue.findById(issueId)
    .select('title status reporterId assignedOfficerId')
    .populate('reporterId', 'name email notificationPrefs deviceTokens');

  if (!issue) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Civic issue not found.');
  }

  // Prevent commenting on terminal issues
  const CLOSED_STATUSES = ['Rejected', 'Merged'];
  if (CLOSED_STATUSES.includes(issue.status)) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      `Cannot comment on an issue with status '${issue.status}'.`
    );
  }

  // Only officers/admins may post internal notes
  const isInternal = Boolean(body.isInternal);
  if (isInternal && author.role !== ROLES.OFFICER && author.role !== ROLES.ADMIN) {
    throw new ApiError(
      HTTP_STATUS.FORBIDDEN,
      'Only officers and administrators can post internal notes.'
    );
  }

  // Upload attachment photos if provided
  const attachments = [];
  if (files && files.length > 0) {
    for (const file of files) {
      const result = await uploadBufferToCloudinary(
        file.buffer,
        file.originalname,
        'comments'
      );
      attachments.push({
        url: result.url,
        publicId: result.publicId,
        name: file.originalname,
      });
    }
  }

  const comment = await Comment.create({
    issueId,
    authorId: author._id,
    content: body.content,
    isInternal,
    attachments,
  });

  if (author.role === ROLES.ADMIN) {
    await AuditLog.create({ userId: author._id, action: 'ADMIN_COMMENT_CREATE', resource: 'Comment', resourceId: comment._id, changes: { before: null, after: { issueId, isInternal, content: body.content } } });
  }

  const populated = await Comment.findById(comment._id).populate(
    'authorId',
    'name email role avatar'
  );

  // ── Notify reporter about new public comment (skip self-notification) ─────
  if (
    !isInternal &&
    issue.reporterId &&
    issue.reporterId._id.toString() !== author._id.toString()
  ) {
    await dispatchNotification({
      userId: issue.reporterId._id,
      title: 'New comment on your issue',
      message: `${author.name} commented on your issue "${issue.title}": "${body.content.substring(0, 120)}${body.content.length > 120 ? '…' : ''}"`,
      type: NOTIFICATION_TYPE.COMMENT_ADDED,
      entityType: 'Comment',
      entityId: comment._id,
    });
  }

  // ── Notify assigned officer about citizen comment ─────────────────────────
  if (
    !isInternal &&
    issue.assignedOfficerId &&
    issue.assignedOfficerId.toString() !== author._id.toString() &&
    author.role === ROLES.CITIZEN
  ) {
    await dispatchNotification({
      userId: issue.assignedOfficerId,
      title: 'Citizen commented on assigned issue',
      message: `Citizen ${author.name} commented on issue "${issue.title}": "${body.content.substring(0, 120)}${body.content.length > 120 ? '…' : ''}"`,
      type: NOTIFICATION_TYPE.COMMENT_ADDED,
      entityType: 'Comment',
      entityId: comment._id,
    });
  }

  logger.debug(`Comment created: issue=${issueId} author=${author._id} internal=${isInternal}`);
  return populated;
};

// ─── List comments ────────────────────────────────────────────────────────────

/**
 * Retrieve paginated comments for an issue.
 *
 * @param {string}  issueId
 * @param {object}  options
 * @param {number}  [options.page=1]
 * @param {number}  [options.limit=20]
 * @param {string}  requesterRole  - Reader's role; officers see internal notes
 * @returns {Promise<{ comments, meta }>}
 */
export const listComments = async (issueId, { page = 1, limit = 20 } = {}, requesterRole) => {
  if (!mongoose.Types.ObjectId.isValid(issueId)) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid Issue ID format.');
  }

  const pageNum = Math.max(1, parseInt(page, 10));
  const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10)));
  const skip = (pageNum - 1) * limitNum;

  // Officers and admins see all comments; citizens only see public ones
  const filter = { issueId };
  if (requesterRole !== ROLES.OFFICER && requesterRole !== ROLES.ADMIN) {
    filter.isInternal = false;
  }

  const [comments, total] = await Promise.all([
    Comment.find(filter)
      .sort({ createdAt: 1 })
      .skip(skip)
      .limit(limitNum)
      .populate('authorId', 'name email role avatar'),
    Comment.countDocuments(filter),
  ]);

  const totalPages = Math.ceil(total / limitNum);

  return {
    comments,
    meta: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages,
      hasMore: pageNum < totalPages,
    },
  };
};

// ─── Delete comment ───────────────────────────────────────────────────────────

/**
 * Delete a comment.
 * Only the author or an admin may delete a comment.
 *
 * @param {string} commentId
 * @param {object} requestor - req.user
 */
export const deleteComment = async (commentId, requestor) => {
  if (!mongoose.Types.ObjectId.isValid(commentId)) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid Comment ID format.');
  }

  const comment = await Comment.findById(commentId);
  if (!comment) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Comment not found.');
  }

  const isAuthor = comment.authorId.toString() === requestor._id.toString();
  const isAdmin  = requestor.role === ROLES.ADMIN;

  if (!isAuthor && !isAdmin) {
    throw new ApiError(
      HTTP_STATUS.FORBIDDEN,
      'You do not have permission to delete this comment.'
    );
  }

  const before = { issueId: comment.issueId, authorId: comment.authorId, isInternal: comment.isInternal, content: comment.content };
  await comment.deleteOne();
  if (isAdmin) {
    await AuditLog.create({ userId: requestor._id, action: 'ADMIN_COMMENT_DELETE', resource: 'Comment', resourceId: comment._id, changes: { before, after: null } });
  }
  logger.debug(`Comment deleted: id=${commentId} by=${requestor._id}`);
};

export default { createComment, listComments, deleteComment };
