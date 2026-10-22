/**
 * upvote.controller.js
 *
 * POST /issues/:id/upvote  — toggle upvote (authenticate required)
 * GET  /issues/:id/upvote  — check whether the current user has upvoted
 */

import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS } from '../constants/index.js';
import upvoteService from '../services/upvote.service.js';

export const toggleUpvote = asyncHandler(async (req, res) => {
  const result = await upvoteService.toggleUpvote(req.params.id, req.user);
  const message = result.upvoted
    ? 'Upvote added successfully.'
    : 'Upvote removed successfully.';
  return new ApiResponse(HTTP_STATUS.OK, result, message).send(res);
});

export const checkUpvote = asyncHandler(async (req, res) => {
  const upvoted = await upvoteService.hasUserUpvoted(req.params.id, req.user._id);
  return new ApiResponse(HTTP_STATUS.OK, { upvoted }, 'Upvote status retrieved.').send(res);
});

export default { toggleUpvote, checkUpvote };
