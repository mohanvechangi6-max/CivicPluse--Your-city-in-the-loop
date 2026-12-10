import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { Department } from '../models/Department.js';
import { Ward } from '../models/Ward.js';
import { Category } from '../models/Category.js';
import { SLAPolicy } from '../models/SLAPolicy.js';
import { Issue } from '../models/Issue.js';
import { AuditLog } from '../models/AuditLog.js';
import { Escalation } from '../models/Escalation.js';
import { EscalationRule } from '../models/EscalationRule.js';
import { ISSUE_STATUS, ROLES, HTTP_STATUS } from '../constants/index.js';
import { ApiError } from '../utils/ApiError.js';
import authService from './auth.service.js';
import { invalidateAnalyticsCache } from './analytics.service.js';
import { emitPublicAnalyticsUpdated } from '../sockets/index.js';

const resources = { categories: Category, wards: Ward, departments: Department, 'sla-policies': SLAPolicy, 'escalation-rules': EscalationRule };
const resourceFields = {
  categories: ['name', 'code', 'description', 'icon', 'departmentId', 'defaultPriority', 'slaHours', 'isActive'],
  wards: ['name', 'wardNumber', 'zone', 'boundary', 'isActive'],
  departments: ['name', 'code', 'description', 'contactEmail', 'contactPhone', 'headOfficerId', 'isActive'],
  'sla-policies': ['name', 'categoryId', 'priority', 'resolutionTimeHours', 'responseTimeHours', 'escalationLevels', 'isActive'],
  'escalation-rules': ['name', 'departmentId', 'categoryId', 'level', 'afterHoursBreached', 'escalateToUserId', 'escalateToRole', 'reassignToUserId', 'notifyChannels', 'isActive'],
};
const pick = (data, fields) => Object.fromEntries(fields.filter((field) => data[field] !== undefined).map((field) => [field, data[field]]));
const idOrThrow = (id) => {
  if (!mongoose.Types.ObjectId.isValid(id)) throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid resource ID.');
};

const audit = async (actor, action, resource, resourceId, before, after, metadata = {}) => {
  await AuditLog.create({
    userId: actor._id,
    action,
    resource,
    resourceId: resourceId || null,
    ipAddress: metadata.ipAddress || '',
    userAgent: metadata.userAgent || '',
    changes: { before: before || null, after: after || null },
  });
};

export const listResource = async (resourceName) => {
  const Model = resources[resourceName];
  if (!Model) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Unknown admin resource.');
  return Model.find({}).sort({ createdAt: -1 }).lean();
};

export const getResource = async (resourceName, id) => {
  idOrThrow(id);
  const Model = resources[resourceName];
  if (!Model) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Unknown admin resource.');
  const document = await Model.findById(id);
  if (!document) throw new ApiError(HTTP_STATUS.NOT_FOUND, `${Model.modelName} not found.`);
  return document;
};

export const createResource = async (resourceName, data, actor, metadata) => {
  const Model = resources[resourceName];
  if (!Model) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Unknown admin resource.');
  const document = await Model.create(pick(data, resourceFields[resourceName]));
  await audit(actor, `ADMIN_${resourceName.toUpperCase()}_CREATE`, Model.modelName, document._id, null, document.toObject(), metadata);
  return document;
};

export const updateResource = async (resourceName, id, data, actor, metadata) => {
  idOrThrow(id);
  const Model = resources[resourceName];
  if (!Model) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Unknown admin resource.');
  const document = await Model.findById(id);
  if (!document) throw new ApiError(HTTP_STATUS.NOT_FOUND, `${Model.modelName} not found.`);
  const before = document.toObject();
  Object.assign(document, pick(data, resourceFields[resourceName]));
  await document.save();
  await audit(actor, `ADMIN_${resourceName.toUpperCase()}_UPDATE`, Model.modelName, id, before, document.toObject(), metadata);
  return document;
};

export const deactivateResource = async (resourceName, id, actor, metadata) => {
  idOrThrow(id);
  const Model = resources[resourceName];
  if (!Model) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Unknown admin resource.');
  const document = await Model.findById(id);
  if (!document) throw new ApiError(HTTP_STATUS.NOT_FOUND, `${Model.modelName} not found.`);
  const before = document.toObject();
  if (!Model.schema.path('isActive')) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'This resource cannot be deactivated.');
  }
  document.isActive = false;
  await document.save();
  await audit(actor, `ADMIN_${resourceName.toUpperCase()}_DEACTIVATE`, Model.modelName, id, before, document.toObject(), metadata);
  return document;
};

export const createOfficer = async (data, actor, metadata) => {
  const officer = await authService.registerOfficer(data);
  await audit(actor, 'ADMIN_OFFICER_CREATE', 'User', officer._id, null, officer.toJSON(), metadata);
  return officer;
};

export const createUser = async (data, actor, metadata) => {
  if (data.role === ROLES.ADMIN) throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Admin accounts must be provisioned outside this endpoint.');
  if (data.role === ROLES.OFFICER) return createOfficer(data, actor, metadata);
  const user = await User.create({ name: data.name, email: data.email, passwordHash: data.password, phone: data.phone, wardId: data.wardId || null, role: ROLES.CITIZEN, isVerified: true });
  await audit(actor, 'ADMIN_USER_CREATE', 'User', user._id, null, user.toJSON(), metadata);
  return user;
};

const updateUser = async (id, data, actor, metadata, officersOnly = false) => {
  idOrThrow(id);
  const user = await User.findById(id);
  if (!user || (officersOnly && user.role !== ROLES.OFFICER)) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'User not found.');
  if (user._id.equals(actor._id) && (data.isActive === false || data.role && data.role !== ROLES.ADMIN)) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'You cannot deactivate or demote your own admin account.');
  }
  if (user.role === ROLES.ADMIN && user.isActive && (data.isActive === false || data.role && data.role !== ROLES.ADMIN)) {
    const activeAdmins = await User.countDocuments({ role: ROLES.ADMIN, isActive: true });
    if (activeAdmins <= 1) throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'The last active administrator cannot be deactivated or demoted.');
  }
  if (data.role === ROLES.OFFICER) {
    const departmentId = data.departmentId || user.departmentId;
    const wardId = data.wardId || user.wardId;
    if (!departmentId || !wardId) throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Officer role requires both departmentId and wardId.');
    const [department, ward] = await Promise.all([Department.exists({ _id: departmentId }), Ward.exists({ _id: wardId })]);
    if (!department || !ward) throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'A valid department and ward are required for officer role.');
  }
  const allowed = ['name', 'phone', 'role', 'isActive', 'departmentId', 'wardId'];
  const before = user.toObject();
  for (const field of allowed) if (data[field] !== undefined && !(officersOnly && field === 'role')) user[field] = data[field];
  await user.save();
  await audit(actor, officersOnly ? 'ADMIN_OFFICER_UPDATE' : 'ADMIN_USER_UPDATE', 'User', id, before, user.toObject(), metadata);
  return user;
};

export const updateUserById = (...args) => updateUser(...args, false);
export const updateOfficer = (...args) => updateUser(...args, true);
export const deactivateUser = async (id, actor, metadata, officersOnly = false) => updateUser(id, { isActive: false }, actor, metadata, officersOnly);

export const listUsers = async ({ role, page = 1, limit = 50 } = {}) => {
  const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 50));
  const filter = role ? { role } : {};
  const [users, total] = await Promise.all([
    User.find(filter).select('-passwordHash -refreshTokenHash -deviceTokens').sort({ createdAt: -1 }).skip((pageNum - 1) * limitNum).limit(limitNum).populate('departmentId', 'name code').populate('wardId', 'name wardNumber'),
    User.countDocuments(filter),
  ]);
  return { users, meta: { total, page: pageNum, limit: limitNum, totalPages: Math.ceil(total / limitNum) } };
};

export const getUserById = async (id, officersOnly = false) => {
  idOrThrow(id);
  const filter = officersOnly ? { _id: id, role: ROLES.OFFICER } : { _id: id };
  const user = await User.findOne(filter).select('-passwordHash -refreshTokenHash -deviceTokens').populate('departmentId', 'name code').populate('wardId', 'name wardNumber');
  if (!user) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'User not found.');
  return user;
};

export const getDashboardStats = async () => {
  const [issueCounts, usersByRole, overdueIssues, activeOfficers] = await Promise.all([
    Issue.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    User.aggregate([{ $match: { isActive: true } }, { $group: { _id: '$role', count: { $sum: 1 } } }]),
    Issue.countDocuments({ deletedAt: null, slaDueAt: { $lt: new Date() }, status: { $nin: [ISSUE_STATUS.RESOLVED, ISSUE_STATUS.REJECTED, ISSUE_STATUS.MERGED] } }),
    User.countDocuments({ role: ROLES.OFFICER, isActive: true }),
  ]);
  const byStatus = Object.fromEntries(issueCounts.map(({ _id, count }) => [_id, count]));
  return {
    totalIssues: Object.values(byStatus).reduce((sum, n) => sum + n, 0),
    issuesByStatus: byStatus,
    overdueIssues,
    activeOfficers,
    activeUsersByRole: Object.fromEntries(usersByRole.map(({ _id, count }) => [_id, count])),
  };
};

export const getOfficerWorkload = async () => {
  const [officers, workloads] = await Promise.all([
    User.find({ role: ROLES.OFFICER, isActive: true }).select('name email departmentId wardId').populate('departmentId', 'name code').populate('wardId', 'name wardNumber').lean(),
    Issue.aggregate([
      { $match: { assignedOfficerId: { $ne: null }, status: { $nin: [ISSUE_STATUS.RESOLVED, ISSUE_STATUS.REJECTED, ISSUE_STATUS.MERGED] } } },
      { $group: { _id: '$assignedOfficerId', openIssues: { $sum: 1 }, overdueIssues: { $sum: { $cond: [{ $lt: ['$slaDueAt', new Date()] }, 1, 0] } } } },
    ]),
  ]);
  const byOfficer = new Map(workloads.map((item) => [item._id.toString(), item]));
  return officers.map((officer) => {
    const workload = byOfficer.get(officer._id.toString());
    return { ...officer, openIssues: workload?.openIssues || 0, overdueIssues: workload?.overdueIssues || 0 };
  }).sort((a, b) => b.openIssues - a.openIssues);
};

export const listAuditLogs = async ({ page = 1, limit = 50, action, resource } = {}) => {
  const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 50));
  const filter = {};
  if (action) filter.action = { $regex: action, $options: 'i' };
  if (resource) filter.resource = resource;
  const [logs, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip((pageNum - 1) * limitNum).limit(limitNum).populate('userId', 'name email role').lean(),
    AuditLog.countDocuments(filter),
  ]);
  return { logs, meta: { total, page: pageNum, limit: limitNum, totalPages: Math.ceil(total / limitNum) } };
};

export const listEscalations = async ({ page = 1, limit = 50, status, level } = {}) => {
  const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 50));
  const filter = {};
  if (status) filter.status = status;
  if (level) filter.currentLevel = Number.parseInt(level, 10);
  const [escalations, total] = await Promise.all([
    Escalation.find(filter).sort({ createdAt: -1 }).skip((pageNum - 1) * limitNum).limit(limitNum)
      .populate('issueId', 'title status priority slaDueAt wardId')
      .populate('triggeredByUserId', 'name role')
      .populate('escalatedTo', 'name role').lean(),
    Escalation.countDocuments(filter),
  ]);
  return { escalations, meta: { total, page: pageNum, limit: limitNum, totalPages: Math.ceil(total / limitNum) } };
};

const csvCell = (value) => {
  const text = String(value ?? '');
  const safe = /^[\s]*[=+@\-]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};
export const exportIssuesCsv = async (actor, metadata) => {
  const issues = await Issue.find({}).select('title description status priority createdAt slaDueAt resolvedAt wardId categoryId departmentId reporterId assignedOfficerId').populate('wardId', 'name wardNumber').populate('categoryId', 'name').populate('departmentId', 'name').populate('reporterId', 'name email').populate('assignedOfficerId', 'name email').lean();
  const columns = ['id', 'title', 'description', 'status', 'priority', 'createdAt', 'slaDueAt', 'resolvedAt', 'ward', 'category', 'department', 'reporterName', 'reporterEmail', 'assignedOfficer'];
  const rows = issues.map((issue) => [issue._id, issue.title, issue.description, issue.status, issue.priority, issue.createdAt?.toISOString(), issue.slaDueAt?.toISOString(), issue.resolvedAt?.toISOString(), issue.wardId?.name, issue.categoryId?.name, issue.departmentId?.name, issue.reporterId?.name, issue.reporterId?.email, issue.assignedOfficerId?.name].map(csvCell).join(','));
  await audit(actor, 'ADMIN_ISSUES_EXPORT_CSV', 'Issue', null, null, { count: issues.length }, metadata);
  return [columns.map(csvCell).join(','), ...rows].join('\r\n');
};

export const softDeleteIssue = async (id, actor, metadata) => {
  idOrThrow(id);
  const issue = await Issue.findById(id);
  if (!issue) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Issue not found.');
  const before = { status: issue.status, deletedAt: issue.deletedAt };
  issue.deletedAt = new Date();
  await issue.save();
  invalidateAnalyticsCache();
  emitPublicAnalyticsUpdated();
  await audit(actor, 'ADMIN_ISSUE_SOFT_DELETE', 'Issue', id, before, { deletedAt: issue.deletedAt }, metadata);
  return { issueId: issue._id, deletedAt: issue.deletedAt };
};

export default { listResource, getResource, createResource, updateResource, deactivateResource, createOfficer, createUser, updateUserById, updateOfficer, deactivateUser, listUsers, getUserById, getDashboardStats, getOfficerWorkload, listAuditLogs, listEscalations, exportIssuesCsv, softDeleteIssue };
