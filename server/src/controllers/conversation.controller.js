import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS } from '../constants/index.js';
import conversationService from '../services/conversation.service.js';
import { emitConversationEvent } from '../sockets/index.js';

export const createForIssue = asyncHandler(async (req, res) => {
  const conversation = await conversationService.getOrCreateConversation(req.params.issueId, req.user);
  return new ApiResponse(HTTP_STATUS.OK, conversation, 'Conversation retrieved.').send(res);
});

export const listConversations = asyncHandler(async (req, res) => {
  const result = await conversationService.listConversations(req.user);
  return new ApiResponse(HTTP_STATUS.OK, result, 'Conversations retrieved.').send(res);
});

export const unreadCounts = asyncHandler(async (req, res) => {
  const result = await conversationService.getUnreadCounts(req.user);
  return new ApiResponse(HTTP_STATUS.OK, result, 'Unread message counts retrieved.').send(res);
});

export const listMessages = asyncHandler(async (req, res) => {
  const result = await conversationService.listMessages(req.params.id, req.user, req.query);
  return new ApiResponse(HTTP_STATUS.OK, result.messages, 'Messages retrieved.', result.meta).send(res);
});

export const createMessage = asyncHandler(async (req, res) => {
  const message = await conversationService.createMessage(req.params.id, req.body.body, req.user);
  await emitConversationEvent(message.conversationId, 'chat:new', message);
  return new ApiResponse(HTTP_STATUS.CREATED, message, 'Message sent.').send(res);
});

export const markRead = asyncHandler(async (req, res) => {
  const result = await conversationService.markConversationRead(req.params.id, req.user, req.body.upToMessageId);
  await emitConversationEvent(result.conversationId, 'chat:read', { ...result, userId: req.user._id });
  return new ApiResponse(HTTP_STATUS.OK, result, 'Conversation marked as read.').send(res);
});

export default { createForIssue, listConversations, unreadCounts, listMessages, createMessage, markRead };
