import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS } from '../constants/index.js';
import analyticsService from '../services/analytics.service.js';

export const getHeatmap = asyncHandler(async (req, res) => {
  const result = await analyticsService.getHeatmap(req.query);
  return new ApiResponse(HTTP_STATUS.OK, result, 'Public issue heatmap retrieved.').send(res);
});

export const getLeaderboard = asyncHandler(async (req, res) => {
  const result = await analyticsService.getLeaderboard(req.query);
  return new ApiResponse(HTTP_STATUS.OK, result.leaderboard, 'Ward leaderboard retrieved.', { scoreBands: result.scoreBands }).send(res);
});

export const getLiveActivity = asyncHandler(async (req, res) => {
  const result = await analyticsService.getLiveActivity(req.query);
  return new ApiResponse(HTTP_STATUS.OK, result, 'Recent public issue activity retrieved.').send(res);
});

export const getWardHistory = asyncHandler(async (req, res) => {
  const result = await analyticsService.getWardPerformanceHistory(req.params.wardId, req.query);
  return new ApiResponse(HTTP_STATUS.OK, result, 'Ward performance history retrieved.').send(res);
});

export default { getHeatmap, getLeaderboard, getLiveActivity, getWardHistory };
