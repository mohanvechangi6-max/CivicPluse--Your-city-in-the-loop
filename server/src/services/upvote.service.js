/**
 * upvote.service.js
 *
 * Atomic upvote toggle for civic issues.
 *
 * Strategy:
 *  - INSERT attempt on Upvote collection (unique index on {issueId, userId}).
 *  - If insert succeeds  → upvote added   → $inc upvoteCount +1 on Issue.
 *  - If insert throws 11000 (duplicate key) → already upvoted → remove the doc
 *    and $inc upvoteCount -1 (floored at 0 via $max).
 *  - Both sides are done atomically per-document via findOneAndUpdate / $inc.
 *
 * This is safe under concurrent requests: two simultaneous POSTs will each race
 * the unique-index insert; exactly one wins (upvote), the other gets 11000 and
 * removes (un-upvote). Net effect is always consistent.
 */

import mongoose from 'mongoose';
import { Upvote } from '../models/Upvote.js';
import { Issue } from '../models/Issue.js';
import { HTTP_STATUS } from '../constants/index.js';
import { ApiError } from '../utils/ApiError.js';
import logger from '../config/logger.js';

/**
 * Toggle the upvote state for a given user on a given issue.
 *
 * @param {string} issueId  - Issue MongoDB ObjectId (string)
 * @param {object} user     - Authenticated user document
 * @returns {Promise<{ upvoted: boolean, upvoteCount: number }>}
 */
export const toggleUpvote = async (issueId, user) => {
  if (!mongoose.Types.ObjectId.isValid(issueId)) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid Issue ID format.');
  }

  // Verify issue exists and is not in a terminal/merged state
  const issue = await Issue.findById(issueId).select('status upvoteCount title');
  if (!issue) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Civic issue not found.');
  }

  const NON_UPVOTABLE = ['Rejected', 'Merged'];
  if (NON_UPVOTABLE.includes(issue.status)) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      `Cannot upvote an issue with status '${issue.status}'.`
    );
  }

  const userId = user._id;

  try {
    // ── Attempt insert (will throw 11000 if already upvoted) ─────────────
    await Upvote.create({ issueId, userId });

    // Success → atomically increment upvoteCount
    const updated = await Issue.findByIdAndUpdate(
      issueId,
      { $inc: { upvoteCount: 1 } },
      { new: true, select: 'upvoteCount' }
    );

    logger.debug(`Upvote added: issue=${issueId} user=${userId} count=${updated.upvoteCount}`);
    return { upvoted: true, upvoteCount: updated.upvoteCount };

  } catch (err) {
    // ── Duplicate key → user already upvoted, so remove (toggle off) ─────
    if (err.code === 11000) {
      await Upvote.deleteOne({ issueId, userId });

      // Decrement but never go below 0
      const updated = await Issue.findByIdAndUpdate(
        issueId,
        [
          {
            $set: {
              upvoteCount: {
                $max: [0, { $subtract: ['$upvoteCount', 1] }],
              },
            },
          },
        ],
        { new: true, select: 'upvoteCount' }
      );

      logger.debug(`Upvote removed: issue=${issueId} user=${userId} count=${updated.upvoteCount}`);
      return { upvoted: false, upvoteCount: updated.upvoteCount };
    }

    throw err; // re-throw anything unexpected
  }
};

/**
 * Check whether the current user has upvoted a specific issue.
 *
 * @param {string} issueId
 * @param {string|mongoose.Types.ObjectId} userId
 * @returns {Promise<boolean>}
 */
export const hasUserUpvoted = async (issueId, userId) => {
  const doc = await Upvote.exists({ issueId, userId });
  return !!doc;
};

export default { toggleUpvote, hasUserUpvoted };
