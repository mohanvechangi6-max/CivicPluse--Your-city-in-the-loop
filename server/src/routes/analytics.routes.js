import { Router } from 'express';
import analyticsController from '../controllers/analytics.controller.js';

const router = Router();

// These endpoints expose only aggregate public metrics and require no authentication.
router.get('/heatmap', analyticsController.getHeatmap);
router.get('/leaderboard', analyticsController.getLeaderboard);
router.get('/activity', analyticsController.getLiveActivity);
router.get('/wards/:wardId/history', analyticsController.getWardHistory);

export default router;
