import mongoose from 'mongoose';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { Issue } from '../models/Issue.js';
import { ROLES, HTTP_STATUS } from '../constants/index.js';
import { ApiError } from '../utils/ApiError.js';

const MESSAGE_LIMIT = 20;
const MESSAGE_WINDOW_MS = 60 * 1000;
const messageWindows = new Map();
let lastQuotaCleanupAt = 0;

const validId = (id, label) => {
  if (!mongoose.Types.ObjectId.isValid(id)) throw new ApiError(HTTP_STATUS.BAD_REQUEST, `Invalid ${label} ID.`);
};

const authorizedForIssue = (issue, user) => user.role === ROLES.ADMIN
  || issue.reporterId.toString() === user._id.toString()
  || issue.assignedOfficerId?.toString() === user._id.toString();

export const getOrCreateConversation = async (issueId, user) => {
  validId(issueId, 'issue');
  const issue = await Issue.findById(issueId).select('reporterId assignedOfficerId title status createdAt');
  if (!issue) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Issue not found.');
  if (!authorizedForIssue(issue, user)) throw new ApiError(HTTP_STATUS.FORBIDDEN, 'You are not allowed to access this issue conversation.');
  const participants = [...new Set([issue.reporterId.toString(), issue.assignedOfficerId?.toString()].filter(Boolean))];
  try {
    return await Conversation.findOneAndUpdate(
      { issueId: issue._id },
      { $set: { participants }, $setOnInsert: { lastMessageAt: issue.createdAt || new Date() } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).populate('issueId', 'title status reporterId assignedOfficerId');
  } catch (error) {
    if (error.code !== 11000) throw error;
    return Conversation.findOne({ issueId: issue._id }).populate('issueId', 'title status reporterId assignedOfficerId');
  }
};

export const authorizeConversation = async (conversationId, user) => {
  validId(conversationId, 'conversation');
  const conversation = await Conversation.findById(conversationId);
  if (!conversation) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Conversation not found.');
  const issue = await Issue.findById(conversation.issueId).select('reporterId assignedOfficerId');
  if (!issue) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Conversation issue not found.');
  if (!authorizedForIssue(issue, user)) throw new ApiError(HTTP_STATUS.FORBIDDEN, 'You are not allowed to access this conversation.');
  return { conversation, issue };
};

const consumeMessageQuota = (userId) => {
  const now = Date.now();
  if (now - lastQuotaCleanupAt >= MESSAGE_WINDOW_MS) {
    for (const [id, window] of messageWindows) if (now - window.startedAt >= MESSAGE_WINDOW_MS) messageWindows.delete(id);
    lastQuotaCleanupAt = now;
  }
  const key = userId.toString();
  const current = messageWindows.get(key);
  if (!current || now - current.startedAt >= MESSAGE_WINDOW_MS) {
    messageWindows.set(key, { startedAt: now, count: 1 });
    return;
  }
  if (current.count >= MESSAGE_LIMIT) throw new ApiError(HTTP_STATUS.TOO_MANY_REQUESTS, 'Message limit reached. Try again in a minute.');
  current.count += 1;
};

export const createMessage = async (conversationId, body, user) => {
  const text = typeof body === 'string' ? body.trim() : '';
  if (!text || text.length > 2000) throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Message must contain 1 to 2000 characters.');
  const { conversation } = await authorizeConversation(conversationId, user);
  consumeMessageQuota(user._id);
  const message = await Message.create({ conversationId: conversation._id, senderId: user._id, body: text, readBy: [user._id] });
  await Conversation.updateOne({ _id: conversation._id }, { $set: { lastMessage: message._id, lastMessageAt: message.createdAt } });
  return Message.findById(message._id).populate('senderId', 'name role avatar');
};

export const listMessages = async (conversationId, user, { page = 1, limit = 50 } = {}) => {
  const { conversation } = await authorizeConversation(conversationId, user);
  const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 50));
  const filter = { conversationId: conversation._id };
  const [messages, total] = await Promise.all([
    Message.find(filter).sort({ createdAt: 1, _id: 1 }).skip((pageNum - 1) * limitNum).limit(limitNum).populate('senderId', 'name role avatar'),
    Message.countDocuments(filter),
  ]);
  return { messages, meta: { total, page: pageNum, limit: limitNum, totalPages: Math.ceil(total / limitNum) } };
};

export const markConversationRead = async (conversationId, user, upToMessageId) => {
  const { conversation } = await authorizeConversation(conversationId, user);
  const filter = { conversationId: conversation._id, senderId: { $ne: user._id }, readBy: { $ne: user._id } };
  if (upToMessageId) {
    validId(upToMessageId, 'message');
    const marker = await Message.findOne({ _id: upToMessageId, conversationId: conversation._id }).select('createdAt');
    if (!marker) throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Read cursor message does not belong to this conversation.');
    filter.createdAt = { $lte: marker.createdAt };
  }
  const result = await Message.updateMany(filter, { $addToSet: { readBy: user._id } });
  return { conversationId: conversation._id, readCount: result.modifiedCount };
};

export const listConversations = async (user) => {
  const accessibleIssues = user.role === ROLES.ADMIN
    ? null
    : await Issue.find({ $or: [{ reporterId: user._id }, { assignedOfficerId: user._id }] }).distinct('_id');
  const filter = user.role === ROLES.ADMIN ? {} : { issueId: { $in: accessibleIssues } };
  let conversations = await Conversation.find(filter).sort({ lastMessageAt: -1 }).populate('issueId', 'title status reporterId assignedOfficerId').populate('lastMessage').lean();
  if (user.role !== ROLES.ADMIN) {
    conversations = conversations.filter(({ issueId }) => issueId && authorizedForIssue(issueId, user));
  }
  const ids = conversations.map((conversation) => conversation._id);
  if (!ids.length) return [];
  const unread = await Message.aggregate([
    { $match: { conversationId: { $in: ids }, senderId: { $ne: user._id }, readBy: { $ne: user._id } } },
    { $group: { _id: '$conversationId', count: { $sum: 1 } } },
  ]);
  const unreadByConversation = new Map(unread.map((item) => [item._id.toString(), item.count]));
  return conversations.map((conversation) => ({ ...conversation, unreadCount: unreadByConversation.get(conversation._id.toString()) || 0 }));
};

export const getUnreadCounts = async (user) => {
  const accessibleIssues = user.role === ROLES.ADMIN
    ? null
    : await Issue.find({ $or: [{ reporterId: user._id }, { assignedOfficerId: user._id }] }).distinct('_id');
  const conversationFilter = user.role === ROLES.ADMIN ? {} : { issueId: { $in: accessibleIssues } };
  let conversations = await Conversation.find(conversationFilter).select('_id issueId').populate('issueId', 'reporterId assignedOfficerId');
  if (user.role !== ROLES.ADMIN) {
    conversations = conversations.filter(({ issueId }) => issueId && authorizedForIssue(issueId, user));
  }
  if (!conversations.length) return { total: 0, conversations: [] };
  const unread = await Message.aggregate([
    { $match: { conversationId: { $in: conversations.map(({ _id }) => _id) }, senderId: { $ne: user._id }, readBy: { $ne: user._id } } },
    { $group: { _id: '$conversationId', count: { $sum: 1 } } },
  ]);
  const counts = unread.map(({ _id, count }) => ({ conversationId: _id, unreadCount: count }));
  return { total: counts.reduce((sum, item) => sum + item.unreadCount, 0), conversations: counts };
};

export default { getOrCreateConversation, authorizeConversation, createMessage, listMessages, markConversationRead, listConversations, getUnreadCounts };
