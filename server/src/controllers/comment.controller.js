/**
 * comment.controller.js
 *
 * POST   /issues/:id/comments        — create comment (all authenticated users)
 * GET    /issues/:id/comments        — list comments (citizens: public only)
 * DELETE /issues/:id/comments/:cid  — delete comment (author or admin)
 */

import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS } from '../constants/index.js';
import commentService from '../services/comment.service.js';

export const createComment = asyncHandler(async (req, res) => {
  const comment = await commentService.createComment(
    req.params.id,
    req.body,
    req.files || [],
    req.user
  );
  return new ApiResponse(HTTP_STATUS.CREATED, comment, 'Comment posted successfully.').send(res);
});

export const listComments = asyncHandler(async (req, res) => {
  const { page, limit } = req.query;
  const result = await commentService.listComments(
    req.params.id,
    { page, limit },
    req.user?.role    // may be undefined for unauthenticated – treated as citizen-level
  );
  return new ApiResponse(
    HTTP_STATUS.OK,
    result.comments,
    'Comments retrieved successfully.',
    result.meta
  ).send(res);
});

export const deleteComment = asyncHandler(async (req, res) => {
  await commentService.deleteComment(req.params.cid, req.user);
  return new ApiResponse(HTTP_STATUS.OK, null, 'Comment deleted successfully.').send(res);
});

export default { createComment, listComments, deleteComment };
