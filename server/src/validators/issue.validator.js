import { z } from 'zod';
import { ISSUE_STATUS, ISSUE_PRIORITY } from '../constants/index.js';

export const patchStatusSchema = z.object({
  body: z.object({
    status: z.nativeEnum(ISSUE_STATUS, {
      required_error: 'New status is required.',
      invalid_type_error: `Status must be one of: ${Object.values(ISSUE_STATUS).join(', ')}.`,
    }),
    remarks: z.string().max(1000, 'Remarks cannot exceed 1000 characters').optional(),
  }),
});

export const manualEscalationSchema = z.object({
  body: z.object({
    reason: z.string().trim().min(1).max(500).optional(),
    targetUserId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid target user ID').optional(),
  }).default({}),
});

export const createIssueSchema = z.object({
  body: z.object({
    title: z.string().min(3, 'Title must be at least 3 characters').max(200),
    description: z.string().min(10, 'Description must be at least 10 characters').max(4000),
    categoryId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid category ID'),
    wardId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid ward ID').optional().nullable(),
    departmentId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid department ID').optional().nullable(),
    priority: z.nativeEnum(ISSUE_PRIORITY).optional(),
    latitude: z.coerce.number().min(-90).max(90).optional(),
    longitude: z.coerce.number().min(-180).max(180).optional(),
    address: z
      .union([
        z.string().transform((val) => {
          try {
            return JSON.parse(val);
          } catch {
            return { formattedAddress: val };
          }
        }),
        z.object({
          street: z.string().optional(),
          landmark: z.string().optional(),
          city: z.string().optional(),
          postalCode: z.string().optional(),
          formattedAddress: z.string().optional(),
        }),
      ])
      .optional(),
  }),
});

export const updateIssueSchema = z.object({
  body: z.object({
    title: z.string().min(3).max(200).optional(),
    description: z.string().min(10).max(4000).optional(),
    categoryId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
    priority: z.nativeEnum(ISSUE_PRIORITY).optional(),
    address: z.any().optional(),
  }),
});

export const nearbyIssuesSchema = z.object({
  query: z.object({
    longitude: z.coerce.number().min(-180).max(180, 'Longitude must be between -180 and 180'),
    latitude: z.coerce.number().min(-90).max(90, 'Latitude must be between -90 and 90'),
    maxDistance: z.coerce.number().min(1).max(50000).default(5000), // In meters (default 5km, max 50km)
    minDistance: z.coerce.number().min(0).default(0),
    categoryId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
    status: z.nativeEnum(ISSUE_STATUS).optional(),
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(10),
  }),
});

export const listIssuesSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(10),
    sort: z.string().default('-createdAt'),
    status: z.nativeEnum(ISSUE_STATUS).optional(),
    priority: z.nativeEnum(ISSUE_PRIORITY).optional(),
    categoryId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
    wardId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
    departmentId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
    reporterId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
    assignedOfficerId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
    search: z.string().optional(),
  }),
});

export default {
  createIssueSchema,
  updateIssueSchema,
  nearbyIssuesSchema,
  listIssuesSchema,
  patchStatusSchema,
};

