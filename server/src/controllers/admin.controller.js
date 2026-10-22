import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS } from '../constants/index.js';
import adminService from '../services/admin.service.js';

const metadata = (req) => ({ ipAddress: req.ip, userAgent: req.get('user-agent') || '' });

export const listResource = asyncHandler(async (req, res) => new ApiResponse(HTTP_STATUS.OK, await adminService.listResource(req.params.resource), `${req.params.resource} retrieved.`).send(res));
export const getResource = asyncHandler(async (req, res) => new ApiResponse(HTTP_STATUS.OK, await adminService.getResource(req.params.resource, req.params.id), `${req.params.resource} retrieved.`).send(res));
export const createResource = asyncHandler(async (req, res) => new ApiResponse(HTTP_STATUS.CREATED, await adminService.createResource(req.params.resource, req.body, req.user, metadata(req)), `${req.params.resource} created.`).send(res));
export const updateResource = asyncHandler(async (req, res) => new ApiResponse(HTTP_STATUS.OK, await adminService.updateResource(req.params.resource, req.params.id, req.body, req.user, metadata(req)), `${req.params.resource} updated.`).send(res));
export const deactivateResource = asyncHandler(async (req, res) => new ApiResponse(HTTP_STATUS.OK, await adminService.deactivateResource(req.params.resource, req.params.id, req.user, metadata(req)), `${req.params.resource} deactivated.`).send(res));
export const listUsers = asyncHandler(async (req, res) => {
  const result = await adminService.listUsers(req.query);
  return new ApiResponse(HTTP_STATUS.OK, result.users, 'Users retrieved.', result.meta).send(res);
});
export const getUser = asyncHandler(async (req, res) => new ApiResponse(HTTP_STATUS.OK, await adminService.getUserById(req.params.id), 'User retrieved.').send(res));
export const getOfficer = asyncHandler(async (req, res) => new ApiResponse(HTTP_STATUS.OK, await adminService.getUserById(req.params.id, true), 'Officer retrieved.').send(res));
export const createUser = asyncHandler(async (req, res) => new ApiResponse(HTTP_STATUS.CREATED, await adminService.createUser(req.body, req.user, metadata(req)), 'User created.').send(res));
export const updateUser = asyncHandler(async (req, res) => new ApiResponse(HTTP_STATUS.OK, await adminService.updateUserById(req.params.id, req.body, req.user, metadata(req)), 'User updated.').send(res));
export const deactivateUser = asyncHandler(async (req, res) => new ApiResponse(HTTP_STATUS.OK, await adminService.deactivateUser(req.params.id, req.user, metadata(req)), 'User deactivated.').send(res));
export const createOfficer = asyncHandler(async (req, res) => new ApiResponse(HTTP_STATUS.CREATED, await adminService.createOfficer(req.body, req.user, metadata(req)), 'Officer created.').send(res));
export const updateOfficer = asyncHandler(async (req, res) => new ApiResponse(HTTP_STATUS.OK, await adminService.updateOfficer(req.params.id, req.body, req.user, metadata(req)), 'Officer updated.').send(res));
export const deactivateOfficer = asyncHandler(async (req, res) => new ApiResponse(HTTP_STATUS.OK, await adminService.deactivateUser(req.params.id, req.user, metadata(req), true), 'Officer deactivated.').send(res));
export const listOfficers = asyncHandler(async (req, res) => {
  const result = await adminService.listUsers({ ...req.query, role: 'officer' });
  return new ApiResponse(HTTP_STATUS.OK, result.users, 'Officers retrieved.', result.meta).send(res);
});
export const dashboard = asyncHandler(async (_req, res) => new ApiResponse(HTTP_STATUS.OK, await adminService.getDashboardStats(), 'Dashboard statistics retrieved.').send(res));
export const officerWorkload = asyncHandler(async (_req, res) => new ApiResponse(HTTP_STATUS.OK, await adminService.getOfficerWorkload(), 'Officer workload retrieved.').send(res));
export const auditLogs = asyncHandler(async (req, res) => {
  const result = await adminService.listAuditLogs(req.query);
  return new ApiResponse(HTTP_STATUS.OK, result.logs, 'Audit logs retrieved.', result.meta).send(res);
});
export const escalations = asyncHandler(async (req, res) => {
  const result = await adminService.listEscalations(req.query);
  return new ApiResponse(HTTP_STATUS.OK, result.escalations, 'Escalations retrieved.', result.meta).send(res);
});
export const exportIssues = asyncHandler(async (req, res) => {
  const csv = await adminService.exportIssuesCsv(req.user, metadata(req));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="issues.csv"');
  return res.status(HTTP_STATUS.OK).send(csv);
});
export const deleteIssue = asyncHandler(async (req, res) => new ApiResponse(HTTP_STATUS.OK, await adminService.softDeleteIssue(req.params.id, req.user, metadata(req)), 'Issue soft-deleted.').send(res));

export default { listResource, getResource, createResource, updateResource, deactivateResource, listUsers, getUser, getOfficer, createUser, updateUser, deactivateUser, createOfficer, updateOfficer, deactivateOfficer, listOfficers, dashboard, officerWorkload, auditLogs, escalations, exportIssues, deleteIssue };
