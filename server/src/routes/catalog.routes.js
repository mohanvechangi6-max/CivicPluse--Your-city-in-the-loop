import { Router } from 'express';
import catalogController from '../controllers/catalog.controller.js';

const router = Router();
router.get('/categories', catalogController.categories);
router.get('/wards', catalogController.wards);
router.get('/departments', catalogController.departments);

export default router;
