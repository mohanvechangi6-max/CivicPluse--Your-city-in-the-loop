import { Router } from 'express';
import issueController from '../controllers/issue.controller.js';
import upvoteController from '../controllers/upvote.controller.js';
import mergeController from '../controllers/merge.controller.js';
import commentController from '../controllers/comment.controller.js';
import duplicateController from '../controllers/duplicate.controller.js';
import paymentController from '../controllers/payment.controller.js';
import { authenticate, optionalAuthenticate, authorize } from '../middlewares/auth.middleware.js';
import { uploadPhotos, handleUploadError } from '../middlewares/upload.middleware.js';
import validate from '../middlewares/validate.middleware.js';
import {
  createIssueSchema,
  updateIssueSchema,
  nearbyIssuesSchema,
  listIssuesSchema,
  patchStatusSchema,
  manualEscalationSchema,
} from '../validators/issue.validator.js';
import {
  mergeIssueSchema,
  createCommentSchema,
  listCommentsSchema,
  duplicateSearchSchema,
} from '../validators/social.validator.js';
import { ROLES } from '../constants/index.js';

const router = Router();

// ── Public / Authenticated read routes ───────────────────────────────────────
router.get('/nearby', validate(nearbyIssuesSchema), issueController.getNearbyIssues);
router.get('/', optionalAuthenticate, validate(listIssuesSchema), issueController.listIssues);
router.get('/:id', authenticate, issueController.getIssueById);
router.get('/:id/sla', authenticate, issueController.getIssueSla);
router.get('/:id/escalations', authenticate, issueController.listIssueEscalations);
router.post('/:id/escalations', authenticate, authorize(ROLES.CITIZEN, ROLES.ADMIN), validate(manualEscalationSchema), issueController.escalateIssue);
router.post('/:id/priority-payment', authenticate, authorize(ROLES.CITIZEN, ROLES.ADMIN), paymentController.createPriorityOrder);

// ── Pre-submission duplicate search (public-ish, no auth required) ─────────
// POST /issues/duplicates/search  — must come BEFORE /:id routes to avoid clash
router.post(
  '/duplicates/search',
  validate(duplicateSearchSchema),
  duplicateController.searchDuplicates
);

// ── Authenticated citizen mutations ───────────────────────────────────────────
router.post(
  '/',
  authenticate,
  uploadPhotos.array('photos', 5),
  handleUploadError,
  validate(createIssueSchema),
  issueController.createIssue
);

router.patch(
  '/:id',
  authenticate,
  validate(updateIssueSchema),
  issueController.updateIssue
);

router.post('/:id/withdraw', authenticate, issueController.withdrawIssue);
router.delete('/:id', authenticate, issueController.withdrawIssue);

// ── Upvote toggle (all authenticated users) ────────────────────────────────
// POST /issues/:id/upvote  — toggle
// GET  /issues/:id/upvote  — check current user's upvote state
router.post('/:id/upvote', authenticate, upvoteController.toggleUpvote);
router.get('/:id/upvote', authenticate, upvoteController.checkUpvote);

// ── Comments (citizen + officer) ───────────────────────────────────────────
// POST   /issues/:id/comments         — create (photo attachments: field "attachments", up to 3)
// GET    /issues/:id/comments         — list (officers see internal notes too)
// DELETE /issues/:id/comments/:cid   — author or admin only
router.post(
  '/:id/comments',
  authenticate,
  uploadPhotos.array('attachments', 3),
  handleUploadError,
  validate(createCommentSchema),
  commentController.createComment
);

router.get(
  '/:id/comments',
  authenticate,                          // require auth so we know the role for filtering
  validate(listCommentsSchema),
  commentController.listComments
);

router.delete(
  '/:id/comments/:cid',
  authenticate,
  commentController.deleteComment
);

// ── Officer: duplicate candidates for existing issue ──────────────────────
// GET /issues/:id/duplicates
router.get(
  '/:id/duplicates',
  authenticate,
  authorize(ROLES.OFFICER, ROLES.ADMIN),
  duplicateController.getDuplicatesForIssue
);

// ── Officer: merge issue into parent ──────────────────────────────────────
// POST /issues/:id/merge   Body: { parentIssueId, remarks? }
router.post(
  '/:id/merge',
  authenticate,
  authorize(ROLES.OFFICER, ROLES.ADMIN),
  validate(mergeIssueSchema),
  mergeController.mergeIssue
);

// ── Officer-only: status transition ──────────────────────────────────────────
// PATCH /issues/:id/status
// Body:  { status: <ISSUE_STATUS>, remarks?: string }
// Files: multipart field "evidencePhotos" (required when transitioning to Resolved)
router.patch(
  '/:id/status',
  authenticate,
  authorize(ROLES.OFFICER, ROLES.ADMIN),
  uploadPhotos.array('evidencePhotos', 5),
  handleUploadError,
  validate(patchStatusSchema),
  issueController.patchStatus
);

export default router;


