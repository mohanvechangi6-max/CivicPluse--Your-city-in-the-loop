import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS } from '../constants/index.js';
import { Notification } from '../models/Notification.js';

export const listNotifications = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  const filter = { userId: req.user._id };
  const [notifications, unreadCount, total] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Notification.countDocuments({ ...filter, isRead: false }),
    Notification.countDocuments(filter),
  ]);
  return new ApiResponse(HTTP_STATUS.OK, notifications, 'Notifications retrieved.', { page, limit, total, unreadCount }).send(res);
});

export const markNotificationRead = asyncHandler(async (req, res) => {
  const notification = await Notification.findOneAndUpdate(
    { _id: req.params.id, userId: req.user._id },
    { $set: { isRead: true, readAt: new Date() } },
    { new: true }
  );
  if (!notification) {
    const error = new Error('Notification not found.');
    error.statusCode = HTTP_STATUS.NOT_FOUND;
    throw error;
  }
  return new ApiResponse(HTTP_STATUS.OK, notification, 'Notification marked as read.').send(res);
});

export const markAllRead = asyncHandler(async (req, res) => {
  const result = await Notification.updateMany({ userId: req.user._id, isRead: false }, { $set: { isRead: true, readAt: new Date() } });
  return new ApiResponse(HTTP_STATUS.OK, { updatedCount: result.modifiedCount }, 'Notifications marked as read.').send(res);
});

export default { listNotifications, markNotificationRead, markAllRead };
