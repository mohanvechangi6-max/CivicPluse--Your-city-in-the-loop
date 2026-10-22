import { Router } from 'express';
import { z } from 'zod';
import conversationController from '../controllers/conversation.controller.js';
import { authenticate } from '../middlewares/auth.middleware.js';
import validate from '../middlewares/validate.middleware.js';

const router = Router();
router.use(authenticate);

router.get('/unread-counts', conversationController.unreadCounts);
router.get('/', conversationController.listConversations);
router.post('/issues/:issueId', conversationController.createForIssue);
router.get('/:id/messages', conversationController.listMessages);
router.post('/:id/messages', validate(z.object({ body: z.object({ body: z.string().trim().min(1).max(2000) }) })), conversationController.createMessage);
router.post('/:id/read', validate(z.object({ body: z.object({ upToMessageId: z.string().optional() }).default({}) })), conversationController.markRead);

export default router;
