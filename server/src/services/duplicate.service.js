/**
 * duplicate.service.js
 *
 * Civic issue duplicate detection combining three signals:
 *
 *  1. Spatial proximity  — same category, within 50 m (2dsphere $geoNear)
 *  2. Recency            — created within the last 30 days
 *  3. Text similarity    — MongoDB text-index score on title + description
 *                          (title weight: 10, description weight: 5, defined in Issue.js)
 *
 * The pipeline returns candidates ranked by a composite score:
 *   compositeScore = (textScore * TEXT_WEIGHT) + (proximityScore * PROXIMITY_WEIGHT)
 *
 * where proximityScore is normalised: 1 − (distanceMeters / MAX_DISTANCE_M)
 *
 * Only active (non-Resolved, non-Rejected, non-Merged) issues are considered.
 */

import mongoose from 'mongoose';
import { Issue } from '../models/Issue.js';
import { ISSUE_STATUS } from '../constants/index.js';
import logger from '../config/logger.js';

// ─── Configuration ────────────────────────────────────────────────────────────
const MAX_DISTANCE_M   = 50;   // 50-metre geo radius
const DAYS_WINDOW      = 30;   // look-back window in days
const TEXT_WEIGHT      = 0.6;  // relative importance of text similarity
const PROXIMITY_WEIGHT = 0.4;  // relative importance of geo proximity
const MIN_TEXT_SCORE   = 1.0;  // candidates below this text score are dropped
const MAX_RESULTS      = 10;   // cap the result list

// Statuses that are considered "active" (worth deduplicating against)
const ACTIVE_STATUSES = [
  ISSUE_STATUS.REPORTED,
  ISSUE_STATUS.ACKNOWLEDGED,
  ISSUE_STATUS.ASSIGNED,
  ISSUE_STATUS.IN_PROGRESS,
  ISSUE_STATUS.ESCALATED,
];

/**
 * Find potential duplicate issues for a new (or existing) issue.
 *
 * @param {object} params
 * @param {string}  params.categoryId   - Category ObjectId string
 * @param {number}  params.longitude    - Longitude of the new issue
 * @param {number}  params.latitude     - Latitude of the new issue
 * @param {string}  params.title        - Title text to match
 * @param {string}  params.description  - Description text to match
 * @param {string}  [params.excludeId]  - Issue _id to exclude (self, when re-checking an existing issue)
 * @returns {Promise<Array>}            - Array of candidate documents with scores
 */
export const findDuplicates = async ({
  categoryId,
  longitude,
  latitude,
  title,
  description,
  excludeId = null,
}) => {
  try {
    const thirtyDaysAgo = new Date(Date.now() - DAYS_WINDOW * 24 * 60 * 60 * 1000);
    const searchText = `${title} ${description}`.trim();

    // ── Stage 1: $geoNear filters by location (50 m) + category + recency ──
    // Note: $geoNear MUST be the first stage; the text index filter is applied
    // as a $match *after* $geoNear because MongoDB does not allow both operators
    // in the same query. Text scores are added via $meta projection in a later stage.
    const geoNearStage = {
      $geoNear: {
        near: { type: 'Point', coordinates: [longitude, latitude] },
        distanceField: 'distanceMeters',
        maxDistance: MAX_DISTANCE_M,
        spherical: true,
        query: {
          categoryId: new mongoose.Types.ObjectId(categoryId),
          status: { $in: ACTIVE_STATUSES },
          createdAt: { $gte: thirtyDaysAgo },
          ...(excludeId && { _id: { $ne: new mongoose.Types.ObjectId(excludeId) } }),
        },
      },
    };

    // ── Run geo pipeline first ───────────────────────────────────────────────
    const geoCandidates = await Issue.aggregate([
      geoNearStage,
      { $limit: 50 }, // cap before text re-scoring
      {
        $project: {
          _id: 1,
          title: 1,
          description: 1,
          status: 1,
          upvoteCount: 1,
          createdAt: 1,
          distanceMeters: 1,
          reporterId: 1,
          categoryId: 1,
          wardId: 1,
        },
      },
    ]);

    if (geoCandidates.length === 0) return [];

    // ── Stage 2: Text similarity scoring via separate $text query ───────────
    // Run a $text search to get text scores for the same candidate IDs.
    const candidateIds = geoCandidates.map((c) => c._id);

    let textScoreMap = {};

    if (searchText.length > 0) {
      try {
        const textResults = await Issue.aggregate([
          {
            $match: {
              $text: { $search: searchText },
              _id: { $in: candidateIds },
            },
          },
          {
            $project: {
              textScore: { $meta: 'textScore' },
            },
          },
        ]);
        textResults.forEach((r) => {
          textScoreMap[r._id.toString()] = r.textScore;
        });
      } catch (textErr) {
        // Text index might not yet exist in older DB (graceful fallback)
        logger.warn(`Text search skipped: ${textErr.message}`);
      }
    }

    // ── Stage 3: Composite scoring + ranking ─────────────────────────────────
    const scored = geoCandidates
      .map((candidate) => {
        const textScore  = textScoreMap[candidate._id.toString()] ?? 0;
        const proxScore  = 1 - candidate.distanceMeters / MAX_DISTANCE_M; // 0..1
        const composite  = textScore * TEXT_WEIGHT + proxScore * PROXIMITY_WEIGHT;

        return {
          ...candidate,
          textScore,
          proximityScore: parseFloat(proxScore.toFixed(4)),
          compositeScore: parseFloat(composite.toFixed(4)),
        };
      })
      // Keep candidates with a meaningful text score OR very close proximity
      .filter(
        (c) => c.textScore >= MIN_TEXT_SCORE || c.distanceMeters < 10
      )
      .sort((a, b) => b.compositeScore - a.compositeScore)
      .slice(0, MAX_RESULTS);

    return scored;
  } catch (err) {
    logger.error(`findDuplicates failed: ${err.message}`);
    return [];
  }
};

/**
 * Lightweight duplicate check used at issue creation time (called by issue.service).
 * Returns raw nearby issues without text scoring for speed.
 *
 * @param {string} categoryId
 * @param {number[]} coordinates  - [longitude, latitude]
 * @param {number}   [maxDistanceMeters=50]
 * @returns {Promise<Array>}
 */
export const quickDuplicateCheck = async (
  categoryId,
  coordinates,
  maxDistanceMeters = MAX_DISTANCE_M
) => {
  try {
    const thirtyDaysAgo = new Date(Date.now() - DAYS_WINDOW * 24 * 60 * 60 * 1000);

    return await Issue.find({
      categoryId,
      status: { $in: ACTIVE_STATUSES },
      createdAt: { $gte: thirtyDaysAgo },
      location: {
        $near: {
          $geometry: { type: 'Point', coordinates },
          $maxDistance: maxDistanceMeters,
        },
      },
    })
      .select('title description status location address createdAt upvoteCount')
      .limit(5);
  } catch (err) {
    logger.warn(`quickDuplicateCheck failed: ${err.message}`);
    return [];
  }
};

export default { findDuplicates, quickDuplicateCheck };
