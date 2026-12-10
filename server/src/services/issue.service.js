import mongoose from 'mongoose';
import { Issue } from '../models/Issue.js';
import { AuditLog } from '../models/AuditLog.js';
import { Category } from '../models/Category.js';
import { Ward } from '../models/Ward.js';
import { StatusHistory } from '../models/StatusHistory.js';
import { ISSUE_STATUS, ISSUE_PRIORITY, HTTP_STATUS, ROLES } from '../constants/index.js';
import { ApiError } from '../utils/ApiError.js';
import { uploadBufferToCloudinary } from '../config/cloudinary.js';
import { resolveCoordinates } from '../utils/exif.util.js';
import { resolveRoutingAndOfficer } from './routing.service.js';
import { computeSlaDueAt } from './sla.service.js';
import { quickDuplicateCheck } from './duplicate.service.js';
import { invalidateAnalyticsCache } from './analytics.service.js';
import { emitPublicAnalyticsUpdated, emitUserEvent } from '../sockets/index.js';
import logger from '../config/logger.js';


/**
 * Auto-detects municipal ward containing the coordinate point via polygon containment
 */
export const autoDetectWard = async (coordinates) => {
  try {
    const ward = await Ward.findOne({
      isActive: true,
      boundary: {
        $geoIntersects: {
          $geometry: {
            type: 'Point',
            coordinates,
          },
        },
      },
    });
    return ward ? ward._id : null;
  } catch (err) {
    logger.warn(`Ward auto-detection failed: ${err.message}`);
    return null;
  }
};

export const createIssue = async (data, files = [], user) => {
  // 1. Resolve GPS coordinates from payload or EXIF metadata
  const { latitude, longitude } = await resolveCoordinates(data, files);
  if (latitude === undefined || longitude === undefined || isNaN(latitude) || isNaN(longitude)) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      'Valid geographical coordinates (latitude and longitude) are required. Please provide them or upload photos containing GPS EXIF metadata.'
    );
  }

  const coordinates = [longitude, latitude];

  // 2. Fetch category to extract department and SLA baseline
  const category = await Category.findById(data.categoryId);
  if (!category) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Selected category does not exist.');
  }

  // 3. Run duplicate check before create (uses duplicate.service: 50 m, 30 days, same category)
  const potentialDuplicates = await quickDuplicateCheck(data.categoryId, coordinates, 50);

  // 4. Auto-detect ward from polygon boundary if not explicitly provided
  let wardId = data.wardId;
  if (!wardId) {
    wardId = await autoDetectWard(coordinates);
  }

  if (!wardId) {
    // Fallback to user's assigned ward if available or first active ward
    wardId = user.wardId || (await Ward.findOne({ isActive: true }))._id;
  }

  // 5. Routing service: match RoutingRule by category + ward (fallback: category only) ->
  // department, then auto-assign to the least-loaded active officer in that department.
  const routingResult = await resolveRoutingAndOfficer(category._id, wardId);
  const departmentId = data.departmentId || routingResult.departmentId || category.departmentId;
  const assignedOfficerId = routingResult.officer ? routingResult.officer._id : null;

  // 6. SLA service: on assignment compute slaDueAt from SLAPolicy (hours by category/priority)
  const priority = data.priority || category.defaultPriority || ISSUE_PRIORITY.MEDIUM;
  const slaResult = await computeSlaDueAt(category._id, priority);
  const slaDueAt = slaResult.slaDueAt;

  // 7. Upload photo buffers to Cloudinary (up to 5 photos)
  const uploadedPhotos = [];
  if (files && files.length > 0) {
    for (const file of files) {
      const uploadResult = await uploadBufferToCloudinary(file.buffer, file.originalname);
      uploadedPhotos.push({
        url: uploadResult.url,
        publicId: uploadResult.publicId,
        caption: data.photoCaptions || '',
        uploadedAt: new Date(),
      });
    }
  }

  // 9. Format address
  let formattedAddress = {};
  if (data.address) {
    formattedAddress = typeof data.address === 'string' ? { formattedAddress: data.address } : data.address;
  }

  // 10. Persist Issue
  const issue = await Issue.create({
    title: data.title,
    description: data.description,
    categoryId: category._id,
    wardId,
    departmentId,
    location: {
      type: 'Point',
      coordinates,
    },
    address: formattedAddress,
    photos: uploadedPhotos,
    status: ISSUE_STATUS.REPORTED,
    priority,
    reporterId: user._id,
    assignedOfficerId,
    slaDueAt,
  });

  // 11. Write StatusHistory entry on creation
  await StatusHistory.create({
    issueId: issue._id,
    fromStatus: ISSUE_STATUS.REPORTED,
    toStatus: issue.status,
    changedBy: user._id,
    remarks: 'Civic issue initially reported by citizen',
    evidencePhotos: uploadedPhotos,
  });
  invalidateAnalyticsCache();
  emitPublicAnalyticsUpdated();

  if (user.role === ROLES.ADMIN) {
    await AuditLog.create({ userId: user._id, action: 'ADMIN_ISSUE_CREATE', resource: 'Issue', resourceId: issue._id, changes: { before: null, after: { title: issue.title, status: issue.status } } });
  }

  const populatedIssue = await Issue.findById(issue._id)
    .populate('categoryId', 'name code icon defaultPriority slaHours')
    .populate('wardId', 'name wardNumber zone')
    .populate('departmentId', 'name code')
    .populate('reporterId', 'name email phone avatar')
    .populate('assignedOfficerId', 'name email phone');

  if (assignedOfficerId) {
    emitUserEvent(assignedOfficerId, 'issue:assigned', { issueId: issue._id.toString() });
  }

  return {
    issue: populatedIssue,
    potentialDuplicates,
  };
};

/**
 * Nearby issues query using MongoDB $geoNear aggregation
 */
export const getNearbyIssues = async ({
  longitude,
  latitude,
  maxDistance = 5000,
  minDistance = 0,
  categoryId,
  status,
  page = 1,
  limit = 10,
}) => {
  const pageNum = parseInt(page, 10) || 1;
  const limitNum = parseInt(limit, 10) || 10;
  const lngNum = parseFloat(longitude);
  const latNum = parseFloat(latitude);
  const maxDistNum = parseFloat(maxDistance) || 5000;
  const minDistNum = parseFloat(minDistance) || 0;

  const match = {};
  if (categoryId) match.categoryId = new mongoose.Types.ObjectId(categoryId);
  if (status) match.status = status;

  const skip = (pageNum - 1) * limitNum;

  const pipeline = [
    {
      $geoNear: {
        near: {
          type: 'Point',
          coordinates: [lngNum, latNum],
        },
        distanceField: 'distanceMeters',
        maxDistance: maxDistNum,
        minDistance: minDistNum,
        spherical: true,
        query: match,
      },
    },
    {
      $lookup: {
        from: 'categories',
        localField: 'categoryId',
        foreignField: '_id',
        as: 'category',
      },
    },
    { $unwind: { path: '$category', preserveNullAndEmptyArrays: true } },
    {
      $lookup: {
        from: 'wards',
        localField: 'wardId',
        foreignField: '_id',
        as: 'ward',
      },
    },
    { $unwind: { path: '$ward', preserveNullAndEmptyArrays: true } },
    {
      $lookup: {
        from: 'departments',
        localField: 'departmentId',
        foreignField: '_id',
        as: 'department',
      },
    },
    { $unwind: { path: '$department', preserveNullAndEmptyArrays: true } },
    {
      $facet: {
        data: [{ $skip: skip }, { $limit: limitNum }],
        totalCount: [{ $count: 'count' }],
      },
    },
  ];

  const results = await Issue.aggregate(pipeline);
  const data = results[0]?.data || [];
  const total = results[0]?.totalCount[0]?.count || 0;
  const totalPages = Math.ceil(total / limitNum);

  return {
    data,
    meta: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages,
      hasMore: pageNum < totalPages,
    },
  };
};

export const listIssues = async (filters = {}, pagination = {}) => {
  const pageNum = parseInt(pagination.page, 10) || 1;
  const limitNum = parseInt(pagination.limit, 10) || 10;
  const sort = pagination.sort || '-createdAt';
  const skip = (pageNum - 1) * limitNum;

  const query = {};

  if (filters.status) query.status = filters.status;
  if (filters.priority) query.priority = filters.priority;
  if (filters.categoryId) query.categoryId = filters.categoryId;
  if (filters.wardId) query.wardId = filters.wardId;
  if (filters.departmentId) query.departmentId = filters.departmentId;
  if (filters.reporterId) query.reporterId = filters.reporterId;
  if (filters.assignedOfficerId) query.assignedOfficerId = filters.assignedOfficerId;

  if (filters.search) {
    query.$or = [
      { title: { $regex: filters.search, $options: 'i' } },
      { description: { $regex: filters.search, $options: 'i' } },
    ];
  }

  const [issues, total] = await Promise.all([
    Issue.find(query)
      .sort(sort)
      .skip(skip)
      .limit(limitNum)
      .populate('categoryId', 'name code icon')
      .populate('wardId', 'name wardNumber zone')
      .populate('departmentId', 'name code')
      .populate('reporterId', 'name avatar')
      .populate('assignedOfficerId', 'name'),
    Issue.countDocuments(query),
  ]);

  const totalPages = Math.ceil(total / limitNum);

  return {
    issues,
    meta: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages,
      hasMore: pageNum < totalPages,
    },
  };
};

export const getIssueById = async (id, user) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid Issue ID format.');
  }

  const issue = await Issue.findById(id)
    .populate('categoryId', 'name code icon slaHours defaultPriority')
    .populate('wardId', 'name wardNumber zone boundary')
    .populate('departmentId', 'name code')
    .populate('reporterId', 'name avatar')
    .populate('assignedOfficerId', 'name');

  if (!issue) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Civic issue not found.');
  }

  const isAdmin = user?.role === ROLES.ADMIN;
  const isReporter = issue.reporterId?._id?.toString() === user?._id?.toString();
  const isAssignedOfficer = issue.assignedOfficerId?._id?.toString() === user?._id?.toString();
  if (!isAdmin && !isReporter && !isAssignedOfficer) {
    throw new ApiError(HTTP_STATUS.FORBIDDEN, 'You are not allowed to view this issue.');
  }

  const history = await StatusHistory.find({ issueId: issue._id })
    .sort({ createdAt: -1 })
    .populate('changedBy', 'name role');

  return {
    issue,
    history,
  };
};

/**
 * Edit issue: Citizens can edit only while status = Reported
 */
export const updateIssue = async (id, updateData, user) => {
  const issue = await Issue.findById(id);
  if (!issue) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Civic issue not found.');
  }

  // Citizens can only edit their own issues while status = Reported
  if (user.role === ROLES.CITIZEN) {
    if (issue.reporterId.toString() !== user._id.toString()) {
      throw new ApiError(HTTP_STATUS.FORBIDDEN, 'You can only edit issues reported by yourself.');
    }
    if (issue.status !== ISSUE_STATUS.REPORTED) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        `Cannot edit issue. Citizens can only edit issues while status is 'Reported' (Current status: ${issue.status}).`
      );
    }
  }

  const allowedFields = ['title', 'description', 'categoryId', 'priority', 'address'];
  allowedFields.forEach((field) => {
    if (updateData[field] !== undefined) {
      issue[field] = updateData[field];
    }
  });

  await issue.save();
  invalidateAnalyticsCache();

  if (user.role === ROLES.ADMIN) {
    await AuditLog.create({ userId: user._id, action: 'ADMIN_ISSUE_UPDATE', resource: 'Issue', resourceId: issue._id, changes: { before: null, after: { updatedFields: Object.keys(updateData) } } });
  }
  emitPublicAnalyticsUpdated();

  return Issue.findById(issue._id)
    .populate('categoryId', 'name code icon')
    .populate('wardId', 'name wardNumber zone')
    .populate('departmentId', 'name code');
};

/**
 * Withdraw issue: Citizens can withdraw only while status = Reported
 */
export const withdrawIssue = async (id, user, remarks = 'Withdrawn by reporting citizen') => {
  const issue = await Issue.findById(id);
  if (!issue) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Civic issue not found.');
  }

  if (user.role === ROLES.CITIZEN) {
    if (issue.reporterId.toString() !== user._id.toString()) {
      throw new ApiError(HTTP_STATUS.FORBIDDEN, 'You can only withdraw issues reported by yourself.');
    }
    if (issue.status !== ISSUE_STATUS.REPORTED) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        `Cannot withdraw issue. Citizens can only withdraw while status is 'Reported' (Current status: ${issue.status}).`
      );
    }
  }

  const previousStatus = issue.status;
  issue.status = ISSUE_STATUS.REJECTED;
  await issue.save();

  // Record withdrawal in StatusHistory
  await StatusHistory.create({
    issueId: issue._id,
    fromStatus: previousStatus,
    toStatus: ISSUE_STATUS.REJECTED,
    changedBy: user._id,
    remarks,
  });
  invalidateAnalyticsCache();
  emitPublicAnalyticsUpdated();

  if (user.role === ROLES.ADMIN) {
    await AuditLog.create({ userId: user._id, action: 'ADMIN_ISSUE_WITHDRAW', resource: 'Issue', resourceId: issue._id, changes: { before: { status: previousStatus }, after: { status: issue.status } } });
  }

  return issue;
};

export default {
  autoDetectWard,
  createIssue,
  getNearbyIssues,
  listIssues,
  getIssueById,
  updateIssue,
  withdrawIssue,
};

