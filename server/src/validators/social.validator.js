/**
 * upvote.validator.js  — no body needed; route param :id validated by ObjectId check in service
 * merge.validator.js   }  kept in the same file for brevity
 * comment.validator.js }
 *
 * Zod schemas for the new feature routes.
 */

import { z } from 'zod';

const objectId = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, 'Must be a valid MongoDB ObjectId');

// ─── Merge ────────────────────────────────────────────────────────────────────
export const mergeIssueSchema = z.object({
  body: z.object({
    parentIssueId: objectId,
    remarks: z.string().max(1000).optional(),
  }),
});

// ─── Comments ─────────────────────────────────────────────────────────────────
export const createCommentSchema = z.object({
  body: z.object({
    content: z
      .string()
      .min(1, 'Comment content cannot be empty')
      .max(2000, 'Comment cannot exceed 2000 characters')
      .trim(),
    isInternal: z
      .union([z.boolean(), z.string().transform((v) => v === 'true')])
      .optional()
      .default(false),
  }),
});

export const listCommentsSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(50).default(20),
  }),
});

// ─── Duplicate search (pre-submission) ────────────────────────────────────────
export const duplicateSearchSchema = z.object({
  body: z.object({
    categoryId: objectId,
    latitude: z.coerce.number().min(-90).max(90),
    longitude: z.coerce.number().min(-180).max(180),
    title: z.string().max(200).default(''),
    description: z.string().max(4000).default(''),
  }),
});

export default {
  mergeIssueSchema,
  createCommentSchema,
  listCommentsSchema,
  duplicateSearchSchema,
};
