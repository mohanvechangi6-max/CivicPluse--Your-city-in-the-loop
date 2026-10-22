/**
 * merge.controller.js
 *
 * POST /issues/:id/merge  — officer-only, merges issue :id into a parentIssueId
 *   Body: { parentIssueId, remarks? }
 */

import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS } from '../constants/index.js';
import mergeService from '../services/merge.service.js';

export const mergeIssue = asyncHandler(async (req, res) => {
  const { parentIssueId, remarks } = req.body;
  const result = await mergeService.mergeIssues(
    req.params.id,
    parentIssueId,
    remarks,
    req.user
  );
  return new ApiResponse(
    HTTP_STATUS.OK,
    result,
    `Issue merged successfully. ${result.transferredUpvotes} upvote(s) transferred to parent.`
  ).send(res);
});

export default { mergeIssue };
