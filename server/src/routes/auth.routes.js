import { Router } from 'express';
import authController from '../controllers/auth.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import validate from '../middlewares/validate.middleware.js';
import {
  registerSchema,
  registerOfficerSchema,
  loginSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  updateProfileSchema,
} from '../validators/auth.validator.js';
import { ROLES } from '../constants/index.js';

const router = Router();

// Public routes
router.post('/register', validate(registerSchema), authController.register);
router.post('/login', validate(loginSchema), authController.login);
router.post('/refresh-token', authController.refreshToken);
router.post('/verify-email', validate(verifyEmailSchema), authController.verifyEmail);
router.post('/resend-verification', validate(resendVerificationSchema), authController.resendVerification);
router.post('/forgot-password', validate(forgotPasswordSchema), authController.forgotPassword);
router.post('/reset-password', validate(resetPasswordSchema), authController.resetPassword);

// Authenticated routes
router.use(authenticate); // Applies authentication to remaining routes in this router

router.post('/logout', authController.logout);
router.get('/me', authController.getMe);
router.patch('/me', validate(updateProfileSchema), authController.updateMe);
router.patch('/change-password', validate(changePasswordSchema), authController.changePassword);

// Admin-only route: Officer onboarding
router.post(
  '/register-officer',
  authorize(ROLES.ADMIN),
  validate(registerOfficerSchema),
  authController.registerOfficer
);

export default router;
