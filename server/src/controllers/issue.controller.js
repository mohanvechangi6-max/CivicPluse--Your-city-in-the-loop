import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS, ROLES } from '../constants/index.js';
import issueService from '../services/issue.service.js';
import slaService from '../services/sla.service.js';
import statusService from '../services/status.service.js';
import escalationService from '../services/escalation.service.js';
import adminService from '../services/admin.service.js';


export const createIssue = asyncHandler(async (req, res) => {
  const result = await issueService.createIssue(req.body, req.files, req.user);
  return new ApiResponse(
    HTTP_STATUS.CREATED,
    result,
    'Civic issue reported successfully.'
  ).send(res);
});

export const getNearbyIssues = asyncHandler(async (req, res) => {
  const result = await issueService.getNearbyIssues(req.query);
  return new ApiResponse(
    HTTP_STATUS.OK,
    result.data,
    'Nearby civic issues retrieved.',
    result.meta
  ).send(res);
});

export const listIssues = asyncHandler(async (req, res) => {
  const { page, limit, sort, ...filters } = req.query;
  if (req.user?.role === ROLES.CITIZEN) filters.reporterId = req.user._id.toString();
  if (req.user?.role === ROLES.OFFICER) filters.assignedOfficerId = req.user._id.toString();
  const result = await issueService.listIssues(filters, { page, limit, sort });
  const issues = result.issues.map((issue) => {
    const data = issue.toObject();
    if (!req.user) {
      delete data.reporterId;
      delete data.assignedOfficerId;
      delete data.location;
      delete data.address;
      delete data.photos;
      delete data.description;
    }
    return data;
  });
  return new ApiResponse(
    HTTP_STATUS.OK,
    issues,
    'Civic issues retrieved successfully.',
    result.meta
  ).send(res);
});

export const getIssueById = asyncHandler(async (req, res) => {
  const result = await issueService.getIssueById(req.params.id, req.user);
  return new ApiResponse(
    HTTP_STATUS.OK,
    result,
    'Civic issue details retrieved.'
  ).send(res);
});

export const updateIssue = asyncHandler(async (req, res) => {
  const updatedIssue = await issueService.updateIssue(req.params.id, req.body, req.user);
  return new ApiResponse(
    HTTP_STATUS.OK,
    updatedIssue,
    'Civic issue updated successfully.'
  ).send(res);
});

export const withdrawIssue = asyncHandler(async (req, res) => {
  if (req.user.role === ROLES.ADMIN) {
    const result = await adminService.softDeleteIssue(req.params.id, req.user, { ipAddress: req.ip, userAgent: req.get('user-agent') || '' });
    return new ApiResponse(HTTP_STATUS.OK, result, 'Issue soft-deleted.').send(res);
  }
  const withdrawnIssue = await issueService.withdrawIssue(
    req.params.id,
    req.user,
    req.body.remarks
  );
  return new ApiResponse(
    HTTP_STATUS.OK,
    withdrawnIssue,
    'Civic issue withdrawn successfully.'
  ).send(res);
});

export const getIssueSla = asyncHandler(async (req, res) => {
  const slaStatus = await slaService.getIssueSlaStatus(req.params.id, req.user);
  return new ApiResponse(
    HTTP_STATUS.OK,
    slaStatus,
    'Issue SLA status retrieved successfully.'
  ).send(res);
});

export const escalateIssue = asyncHandler(async (req, res) => {
  const result = await escalationService.manualEscalate(req.params.id, req.body, req.user);
  return new ApiResponse(HTTP_STATUS.CREATED, result, 'Issue escalation recorded.').send(res);
});

export const listIssueEscalations = asyncHandler(async (req, res) => {
  const result = await escalationService.listEscalations(req.params.id, req.query, req.user);
  return new ApiResponse(HTTP_STATUS.OK, result.escalations, 'Issue escalation history retrieved.', result.meta).send(res);
});

export const patchStatus = asyncHandler(async (req, res) => {
  const result = await statusService.patchIssueStatus(
    req.params.id,
    req.body,
    req.files || [],
    req.user
  );
  return new ApiResponse(
    HTTP_STATUS.OK,
    result,
    `Issue status successfully updated to '${req.body.status}'.`
  ).send(res);
});

export default {
  createIssue,
  getNearbyIssues,
  listIssues,
  getIssueById,
  updateIssue,
  withdrawIssue,
  getIssueSla,
  escalateIssue,
  listIssueEscalations,
  patchStatus,
};

