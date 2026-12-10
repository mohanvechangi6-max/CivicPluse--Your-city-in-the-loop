import mongoose from 'mongoose';
import { Issue } from '../models/Issue.js';
import { StatusHistory } from '../models/StatusHistory.js';
import { Ward } from '../models/Ward.js';
import { WardPerformance } from '../models/WardPerformance.js';
import { ISSUE_STATUS } from '../constants/index.js';

const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;
const cache = new Map();
const TERMINAL = [ISSUE_STATUS.RESOLVED, ISSUE_STATUS.REJECTED, ISSUE_STATUS.MERGED];

export const invalidateAnalyticsCache = () => cache.clear();

const cached = async (key, load) => {
  const entry = cache.get(key);
  if (entry && entry.expiresAt > Date.now()) return entry.value;
  if (entry) cache.delete(key);
  const value = await load();
  if (cache.size >= CACHE_MAX_ENTRIES) {
    for (const [cachedKey, cachedValue] of cache) {
      if (cachedValue.expiresAt <= Date.now() || cache.size >= CACHE_MAX_ENTRIES) cache.delete(cachedKey);
    }
  }
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
};

const wardLookupStages = [
  { $lookup: { from: 'wards', localField: '_id', foreignField: '_id', as: 'ward' } },
  { $unwind: '$ward' },
  { $project: { _id: 0, wardId: '$ward._id', wardName: '$ward.name', wardNumber: '$ward.wardNumber', zone: '$ward.zone', issueCount: 1, resolvedCount: 1, resolutionRate: 1, slaCompliance: 1, speedScore: 1, citizenRating: 1, score: 1 } },
];

const metricsGroupStages = [
  { $group: {
    _id: '$wardId',
    issueCount: { $sum: 1 },
    resolvedCount: { $sum: { $cond: [{ $eq: ['$status', ISSUE_STATUS.RESOLVED] }, 1, 0] } },
    compliantResolved: { $sum: { $cond: [{ $and: [
      { $eq: ['$status', ISSUE_STATUS.RESOLVED] },
      { $ne: ['$resolvedAt', null] },
      { $ne: ['$slaDueAt', null] },
      { $lte: ['$resolvedAt', '$slaDueAt'] },
    ] }, 1, 0] } },
    averageResolutionHours: { $avg: { $cond: [
      { $and: [{ $eq: ['$status', ISSUE_STATUS.RESOLVED] }, { $ne: ['$resolvedAt', null] }] },
      { $divide: [{ $subtract: ['$resolvedAt', '$createdAt'] }, 3600000] },
      null,
    ] } },
  } },
  { $addFields: {
    resolutionRate: { $cond: [{ $gt: ['$issueCount', 0] }, { $divide: ['$resolvedCount', '$issueCount'] }, 0] },
    slaCompliance: { $cond: [{ $gt: ['$resolvedCount', 0] }, { $divide: ['$compliantResolved', '$resolvedCount'] }, 0] },
    speedScore: { $max: [0, { $min: [1, { $subtract: [1, { $divide: [{ $ifNull: ['$averageResolutionHours', 720] }, 720] }] }] }] },
    citizenRating: { $literal: 0 },
  } },
  { $addFields: { score: { $add: [
    { $multiply: ['$resolutionRate', 0.4] },
    { $multiply: ['$slaCompliance', 0.3] },
    { $multiply: ['$speedScore', 0.2] },
    { $multiply: ['$citizenRating', 0.1] },
  ] } } },
];

export const getHeatmap = async ({ minLng, minLat, maxLng, maxLat, zoom }) => {
  const values = [minLng, minLat, maxLng, maxLat, zoom].map(Number);
  if (values.some((n) => !Number.isFinite(n)) || values[0] < -180 || values[2] > 180 || values[1] < -90 || values[3] > 90 || values[0] >= values[2] || values[1] >= values[3] || values[4] < 0 || values[4] > 22) {
    const error = new Error('Valid bbox (minLng,minLat,maxLng,maxLat) and zoom from 0 to 22 are required.');
    error.statusCode = 400;
    throw error;
  }
  const [west, south, east, north, level] = values;
  const key = `heatmap:${west}:${south}:${east}:${north}:${level}`;
  return cached(key, async () => {
    const center = [(west + east) / 2, (south + north) / 2];
    const radians = (n) => (n * Math.PI) / 180;
    const distance = 6371000 * Math.acos(Math.min(1, Math.sin(radians(south)) * Math.sin(radians(north)) + Math.cos(radians(south)) * Math.cos(radians(north)) * Math.cos(radians(east - west))));
    const cellSize = 360 / (256 * (2 ** level));
    return Issue.aggregate([
      { $geoNear: { near: { type: 'Point', coordinates: center }, key: 'location', distanceField: 'distanceMeters', maxDistance: Math.max(1, distance), spherical: true, query: { status: { $nin: TERMINAL } } } },
      { $match: { 'location.coordinates.0': { $gte: west, $lte: east }, 'location.coordinates.1': { $gte: south, $lte: north } } },
      { $group: { _id: {
        lng: { $multiply: [{ $round: [{ $divide: [{ $arrayElemAt: ['$location.coordinates', 0] }, cellSize] }, 0] }, cellSize] },
        lat: { $multiply: [{ $round: [{ $divide: [{ $arrayElemAt: ['$location.coordinates', 1] }, cellSize] }, 0] }, cellSize] },
      }, count: { $sum: 1 } } },
      { $project: { _id: 0, longitude: '$_id.lng', latitude: '$_id.lat', count: 1 } },
      { $sort: { count: -1 } },
      { $limit: 2000 },
    ]);
  });
};

export const getLeaderboard = async ({ limit = 20 } = {}) => {
  const boundedLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
  return cached(`leaderboard:${boundedLimit}`, async () => {
    const [result] = await Issue.aggregate([
      ...metricsGroupStages,
      { $facet: {
        leaders: [...wardLookupStages, { $sort: { score: -1, wardNumber: 1 } }, { $limit: boundedLimit }],
        scoreBands: [{ $bucket: { groupBy: '$score', boundaries: [0, 0.2, 0.4, 0.6, 0.8, 1.01], default: 'other', output: { wards: { $sum: 1 } } } }],
      } },
    ]);
    return { leaderboard: result?.leaders || [], scoreBands: result?.scoreBands || [] };
  });
};

export const getLiveActivity = async ({ limit = 12 } = {}) => {
  const boundedLimit = Math.min(20, Math.max(1, Number.parseInt(limit, 10) || 12));
  const entries = await StatusHistory.find()
    .sort({ createdAt: -1 })
    .limit(boundedLimit)
    .populate({
      path: 'issueId',
      select: 'categoryId wardId',
      populate: [
        { path: 'categoryId', select: 'name' },
        { path: 'wardId', select: 'name wardNumber' },
      ],
    })
    .lean();

  return entries.filter((entry) => entry.issueId).map((entry) => ({
    id: entry._id.toString(),
    issueRef: entry.issueId._id.toString().slice(-6).toUpperCase(),
    category: entry.issueId.categoryId?.name || 'Civic issue',
    wardName: entry.issueId.wardId?.name || null,
    wardNumber: entry.issueId.wardId?.wardNumber || null,
    fromStatus: entry.fromStatus,
    toStatus: entry.toStatus,
    occurredAt: entry.createdAt,
  }));
};

export const snapshotMonthlyWardStats = async (at = new Date()) => {
  const month = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
  const nextMonth = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
  const stats = await Issue.aggregate([
    { $match: { createdAt: { $gte: month, $lt: nextMonth } } },
    { $group: {
      _id: { wardId: '$wardId', month: { $dateTrunc: { date: '$createdAt', unit: 'month', timezone: 'UTC' } } },
      issueCount: { $sum: 1 },
      resolvedCount: { $sum: { $cond: [{ $eq: ['$status', ISSUE_STATUS.RESOLVED] }, 1, 0] } },
      compliantResolved: { $sum: { $cond: [{ $and: [{ $eq: ['$status', ISSUE_STATUS.RESOLVED] }, { $ne: ['$resolvedAt', null] }, { $ne: ['$slaDueAt', null] }, { $lte: ['$resolvedAt', '$slaDueAt'] }] }, 1, 0] } },
      averageResolutionHours: { $avg: { $cond: [{ $and: [{ $eq: ['$status', ISSUE_STATUS.RESOLVED] }, { $ne: ['$resolvedAt', null] }] }, { $divide: [{ $subtract: ['$resolvedAt', '$createdAt'] }, 3600000] }, null] } },
    } },
    { $addFields: {
      resolutionRate: { $divide: ['$resolvedCount', '$issueCount'] },
      slaCompliance: { $cond: [{ $gt: ['$resolvedCount', 0] }, { $divide: ['$compliantResolved', '$resolvedCount'] }, 0] },
      speedScore: { $max: [0, { $min: [1, { $subtract: [1, { $divide: [{ $ifNull: ['$averageResolutionHours', 720] }, 720] }] }] }] },
      citizenRating: { $literal: 0 },
    } },
    { $addFields: { score: { $add: [{ $multiply: ['$resolutionRate', 0.4] }, { $multiply: ['$slaCompliance', 0.3] }, { $multiply: ['$speedScore', 0.2] }, { $multiply: ['$citizenRating', 0.1] }] } } },
    { $project: { wardId: '$_id.wardId', month: '$_id.month', issueCount: 1, resolvedCount: 1, resolutionRate: 1, slaCompliance: 1, speedScore: 1, citizenRating: 1, score: 1 } },
  ]);
  if (stats.length) {
    await WardPerformance.bulkWrite(stats.map((item) => ({ updateOne: {
      filter: { wardId: item.wardId, month: item.month || month },
      update: { $set: item },
      upsert: true,
    } })), { ordered: false });
  }
  invalidateAnalyticsCache();
  return { month, wardCount: stats.length };
};

export const getWardPerformanceHistory = async (wardId, { from, to } = {}) => {
  if (!mongoose.Types.ObjectId.isValid(wardId)) {
    const error = new Error('Invalid ward ID.');
    error.statusCode = 400;
    throw error;
  }
  const wardExists = await Ward.exists({ _id: wardId, isActive: true });
  if (!wardExists) {
    const error = new Error('Ward not found.');
    error.statusCode = 404;
    throw error;
  }
  const filter = { wardId };
  if (from || to) filter.month = { ...(from ? { $gte: new Date(from) } : {}), ...(to ? { $lte: new Date(to) } : {}) };
  return cached(`ward-history:${wardId}:${from || ''}:${to || ''}`, () => WardPerformance.find(filter).sort({ month: 1 }).select('-_id wardId month issueCount resolvedCount resolutionRate slaCompliance speedScore citizenRating score').lean());
};

export default { getHeatmap, getLeaderboard, getLiveActivity, snapshotMonthlyWardStats, getWardPerformanceHistory, invalidateAnalyticsCache };
