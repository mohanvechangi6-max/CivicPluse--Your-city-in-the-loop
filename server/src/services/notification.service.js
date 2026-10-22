/**
 * notification.service.js
 *
 * Centralised notification dispatcher.
 * Called after every status change (and wherever else a notification is needed).
 *
 * Responsibilities:
 *  1. Persist a Notification document in MongoDB.
 *  2. Emit a real-time event via Socket.io to the user's private room (user:{id}).
 *  3. Send an email if user.notificationPrefs.email === true.
 *  4. Send an FCM push notification to each deviceToken if user.notificationPrefs.push === true.
 *     (FCM is stubbed — replace the sendFcmPush body with the real firebase-admin call.)
 */

import { Notification } from '../models/Notification.js';
import { User } from '../models/User.js';
import { getIO } from '../sockets/index.js';
import { sendEmail } from './email.service.js';
import { NOTIFICATION_TYPE } from '../constants/index.js';
import logger from '../config/logger.js';

// ─── FCM Stub ────────────────────────────────────────────────────────────────
/**
 * Stub for Firebase Cloud Messaging push notifications.
 *
 * To wire up real FCM, install `firebase-admin`, initialise the app once in
 * `src/config/firebase.js`, import `admin.messaging()` here, and replace the
 * body of this function with:
 *
 *   await admin.messaging().sendMulticast({ tokens, notification: { title, body } });
 *
 * @param {string[]} tokens  - FCM device tokens
 * @param {string}   title   - Notification title
 * @param {string}   body    - Notification body
 * @param {object}   data    - Optional key-value data payload
 */
const sendFcmPush = async (tokens, title, body, data = {}) => {
  if (!tokens || tokens.length === 0) return;

  logger.info(
    `[FCM STUB] Would send push to ${tokens.length} token(s). ` +
    `Title: "${title}" | Body: "${body}" | Data: ${JSON.stringify(data)}`
  );

  /*
   * ── Real FCM implementation (firebase-admin v11+) ───────────────
   * import { getMessaging } from 'firebase-admin/messaging';
   *
   * const message = {
   *   notification: { title, body },
   *   data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
   *   tokens,
   * };
   * const response = await getMessaging().sendEachForMulticast(message);
   * logger.info(`FCM sent: ${response.successCount} ok, ${response.failureCount} failed`);
   * ────────────────────────────────────────────────────────────────
   */
};

// ─── Email template for status changes ───────────────────────────────────────
const buildStatusChangeEmail = (user, issue, fromStatus, toStatus, remarks) => {
  const statusColors = {
    Reported: '#64748b',
    Acknowledged: '#0ea5e9',
    Assigned: '#8b5cf6',
    InProgress: '#f59e0b',
    Resolved: '#22c55e',
    Rejected: '#ef4444',
    Merged: '#6366f1',
    Escalated: '#f97316',
  };

  const color = statusColors[toStatus] || '#0284c7';

  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;
                padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
      <h2 style="color: #0f172a;">CivicPulse — Issue Status Updated</h2>
      <p>Hello <strong>${user.name}</strong>,</p>
      <p>The status of your civic issue has been updated:</p>

      <div style="background:#f8fafc; border-radius:8px; padding:16px; margin:20px 0;
                  border-left:4px solid ${color};">
        <p style="margin:4px 0;"><strong>Issue:</strong> ${issue.title}</p>
        <p style="margin:4px 0;"><strong>Previous Status:</strong> ${fromStatus}</p>
        <p style="margin:4px 0;">
          <strong>New Status:</strong>
          <span style="color:${color}; font-weight:bold;">${toStatus}</span>
        </p>
        ${remarks ? `<p style="margin:4px 0;"><strong>Remarks:</strong> ${remarks}</p>` : ''}
      </div>

      <p style="color:#64748b; font-size:14px;">
        Thank you for using CivicPulse to report and track civic issues.
      </p>
    </div>
  `;
};

// ─── Main dispatcher ─────────────────────────────────────────────────────────

/**
 * Dispatch a notification to a user via all enabled channels.
 *
 * @param {object} options
 * @param {string|mongoose.Types.ObjectId} options.userId       - Recipient user ID
 * @param {string} options.title                                - Short notification title
 * @param {string} options.message                              - Full notification message
 * @param {string} [options.type]                               - NOTIFICATION_TYPE enum value
 * @param {string} [options.entityType]                         - 'Issue' | 'Comment' | ...
 * @param {string|mongoose.Types.ObjectId} [options.entityId]   - Related entity ID
 * @param {object} [options.emailContext]                       - Extra context for email template
 *   @param {object}  emailContext.issue       - Issue document
 *   @param {string}  emailContext.fromStatus  - Previous status string
 *   @param {string}  emailContext.toStatus    - New status string
 *   @param {string}  [emailContext.remarks]   - Officer remarks
 */
export const dispatchNotification = async ({
  userId,
  title,
  message,
  type = NOTIFICATION_TYPE.STATUS_UPDATE,
  entityType = 'Issue',
  entityId = null,
  emailContext = null,
}) => {
  try {
    // 1. Persist notification in MongoDB
    const notification = await Notification.create({
      userId,
      title,
      message,
      type,
      entityType,
      entityId,
    });

    // 2. Fetch user to check notification preferences and device tokens
    const user = await User.findById(userId).select(
      'name email notificationPrefs deviceTokens'
    );

    if (!user) {
      logger.warn(`dispatchNotification: user ${userId} not found – skipping channels.`);
      return notification;
    }

    // 3. Real-time Socket.io emit → room `user:{id}`
    try {
      const io = getIO();
      io.to(`user:${userId}`).emit('notification', {
        _id: notification._id,
        title,
        message,
        type,
        entityType,
        entityId,
        isRead: false,
        createdAt: notification.createdAt,
      });
      logger.debug(`Socket.io notification emitted to room user:${userId}`);
    } catch (socketErr) {
      // Socket.io may not be initialised in test environments – log and continue
      logger.warn(`Socket.io emit failed: ${socketErr.message}`);
    }

    // 4. Email notification (respects notificationPrefs.email)
    if (user.notificationPrefs?.email && emailContext) {
      const html = buildStatusChangeEmail(
        user,
        emailContext.issue,
        emailContext.fromStatus,
        emailContext.toStatus,
        emailContext.remarks
      );

      sendEmail({
        to: user.email,
        subject: `CivicPulse: Issue status changed to ${emailContext.toStatus}`,
        html,
      }).catch((err) =>
        logger.warn(`Email dispatch failed for user ${userId}: ${err.message}`)
      );
    }

    // 5. FCM push notification (respects notificationPrefs.push)
    if (user.notificationPrefs?.push && user.deviceTokens?.length > 0) {
      sendFcmPush(user.deviceTokens, title, message, {
        entityType,
        entityId: entityId ? entityId.toString() : '',
        notificationId: notification._id.toString(),
      }).catch((err) =>
        logger.warn(`FCM push failed for user ${userId}: ${err.message}`)
      );
    }

    return notification;
  } catch (err) {
    // Notification failure must never break the main flow
    logger.error(`dispatchNotification error for user ${userId}: ${err.message}`);
    return null;
  }
};

export default { dispatchNotification };
