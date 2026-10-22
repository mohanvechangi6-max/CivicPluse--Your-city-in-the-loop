import { Router } from 'express';
import { z } from 'zod';
import adminController from '../controllers/admin.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import validate from '../middlewares/validate.middleware.js';
import { registerOfficerSchema } from '../validators/auth.validator.js';
import { ROLES } from '../constants/index.js';
import paymentController from '../controllers/payment.controller.js';

const router = Router();
const objectBody = z.object({ body: z.record(z.unknown()) });
const userCreateSchema = z.object({ body: z.object({
  name: z.string().min(2).max(100), email: z.string().email().toLowerCase().trim(),
  password: z.string().min(8), phone: z.string().trim().optional().nullable(),
  role: z.enum([ROLES.CITIZEN, ROLES.OFFICER]).default(ROLES.CITIZEN),
  wardId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional().nullable(),
  departmentId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
}) });
const userUpdateSchema = z.object({ body: z.object({
  name: z.string().min(2).max(100).optional(), phone: z.string().trim().nullable().optional(),
  role: z.enum(Object.values(ROLES)).optional(), isActive: z.boolean().optional(),
  wardId: z.string().regex(/^[0-9a-fA-F]{24}$/).nullable().optional(),
  departmentId: z.string().regex(/^[0-9a-fA-F]{24}$/).nullable().optional(),
}) });

router.use(authenticate, authorize(ROLES.ADMIN));

router.get('/dashboard', adminController.dashboard);
router.get('/officers/workload', adminController.officerWorkload);
router.get('/audit-logs', adminController.auditLogs);
router.get('/escalations', adminController.escalations);
router.get('/issues/export.csv', adminController.exportIssues);
router.delete('/issues/:id', adminController.deleteIssue);
router.get('/payments', paymentController.listPayments);
router.post('/payments/:id/refund', validate(z.object({ body: z.object({ amount: z.number().int().positive().optional(), reason: z.string().max(256).optional() }).default({}) })), paymentController.refund);

router.get('/users', adminController.listUsers);
router.get('/users/:id', adminController.getUser);
router.post('/users', validate(userCreateSchema), adminController.createUser);
router.patch('/users/:id', validate(userUpdateSchema), adminController.updateUser);
router.delete('/users/:id', adminController.deactivateUser);

router.get('/officers', adminController.listOfficers);
router.get('/officers/:id', adminController.getOfficer);
router.post('/officers', validate(registerOfficerSchema), adminController.createOfficer);
router.patch('/officers/:id', validate(userUpdateSchema), adminController.updateOfficer);
router.delete('/officers/:id', adminController.deactivateOfficer);

const resourceNames = ['categories', 'wards', 'departments', 'sla-policies', 'escalation-rules'];
for (const resource of resourceNames) {
  router.get(`/${resource}`, (req, res, next) => { req.params.resource = resource; next(); }, adminController.listResource);
  router.get(`/${resource}/:id`, (req, res, next) => { req.params.resource = resource; next(); }, adminController.getResource);
  router.post(`/${resource}`, validate(objectBody), (req, res, next) => { req.params.resource = resource; next(); }, adminController.createResource);
  router.patch(`/${resource}/:id`, validate(objectBody), (req, res, next) => { req.params.resource = resource; next(); }, adminController.updateResource);
  router.delete(`/${resource}/:id`, (req, res, next) => { req.params.resource = resource; next(); }, adminController.deactivateResource);
}

export default router;
