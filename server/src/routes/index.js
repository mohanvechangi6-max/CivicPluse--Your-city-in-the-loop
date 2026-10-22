import { Router } from 'express';
import healthRoutes from './health.routes.js';
import authRoutes from './auth.routes.js';
import issueRoutes from './issue.routes.js';
import analyticsRoutes from './analytics.routes.js';
import adminRoutes from './admin.routes.js';
import paymentRoutes from './payment.routes.js';
import conversationRoutes from './conversation.routes.js';
import catalogRoutes from './catalog.routes.js';
import notificationRoutes from './notification.routes.js';

const router = Router();

// Mount sub-routers
router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/issues', issueRoutes);
router.use('/analytics', analyticsRoutes);
router.use('/admin', adminRoutes);
router.use('/payments', paymentRoutes);
router.use('/conversations', conversationRoutes);
router.use('/catalog', catalogRoutes);
router.use('/notifications', notificationRoutes);

export default router;
