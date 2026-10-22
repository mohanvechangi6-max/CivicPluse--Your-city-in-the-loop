/**
 * duplicate.controller.js
 *
 * GET /issues/:id/duplicates  — authenticated, returns ranked duplicate candidates
 *   for an existing issue (re-uses its own coords + text).
 *
 * POST /issues/duplicates/search  — unauthenticated-friendly endpoint to check
 *   duplicates before submission (accepts lat/lon/title/description/categoryId).
 */

import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS } from '../constants/index.js';
import { findDuplicates } from '../services/duplicate.service.js';
import { Issue } from '../models/Issue.js';
import { ApiError } from '../utils/ApiError.js';
import mongoose from 'mongoose';

/**
 * Re-check duplicates for an already-persisted issue.
 * Uses the issue's own coordinates, category, title and description.
 */
export const getDuplicatesForIssue = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid Issue ID format.');
  }

  const issue = await Issue.findById(id).select(
    'title description categoryId location'
  );
  if (!issue) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Civic issue not found.');
  }

  const [longitude, latitude] = issue.location.coordinates;

  const duplicates = await findDuplicates({
    categoryId: issue.categoryId.toString(),
    longitude,
    latitude,
    title: issue.title,
    description: issue.description,
    excludeId: id,
  });

  return new ApiResponse(
    HTTP_STATUS.OK,
    { duplicates, count: duplicates.length },
    duplicates.length > 0
      ? `Found ${duplicates.length} potential duplicate(s).`
      : 'No duplicates found.'
  ).send(res);
});

/**
 * Pre-submission duplicate search (used by the frontend form before posting).
 * Body: { categoryId, latitude, longitude, title, description }
 */
export const searchDuplicates = asyncHandler(async (req, res) => {
  const { categoryId, latitude, longitude, title = '', description = '' } = req.body;

  const duplicates = await findDuplicates({
    categoryId,
    longitude: parseFloat(longitude),
    latitude: parseFloat(latitude),
    title,
    description,
  });

  return new ApiResponse(
    HTTP_STATUS.OK,
    { duplicates, count: duplicates.length },
    duplicates.length > 0
      ? `Found ${duplicates.length} potential duplicate(s).`
      : 'No duplicates found near this location.'
  ).send(res);
});

export default { getDuplicatesForIssue, searchDuplicates };
