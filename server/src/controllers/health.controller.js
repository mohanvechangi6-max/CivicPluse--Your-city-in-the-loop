import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS } from '../constants/index.js';
import healthService from '../services/health.service.js';

export const getHealth = asyncHandler(async (req, res) => {
  const healthData = await healthService.getHealthStatus();
  const isHealthy = healthData.database.status === 'connected';
  return new ApiResponse(
    isHealthy ? HTTP_STATUS.OK : HTTP_STATUS.SERVICE_UNAVAILABLE,
    { ...healthData, status: isHealthy ? 'healthy' : 'degraded' },
    isHealthy ? 'System is healthy and operational.' : 'Database connection is unavailable.'
  ).send(res);
});

export default {
  getHealth,
};
