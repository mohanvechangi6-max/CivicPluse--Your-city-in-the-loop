import { Router } from 'express';
import { z } from 'zod';
import paymentController from '../controllers/payment.controller.js';
import { authenticate } from '../middlewares/auth.middleware.js';
import validate from '../middlewares/validate.middleware.js';

const router = Router();

router.post('/webhook', paymentController.webhook);
router.post('/verify', authenticate, validate(z.object({ body: z.object({
  orderId: z.string().min(1),
  paymentId: z.string().min(1),
  signature: z.string().regex(/^[\da-f]{64}$/i),
}) })), paymentController.verifyCheckout);

export default router;
