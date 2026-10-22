import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS } from '../constants/index.js';
import { Category } from '../models/Category.js';
import { Ward } from '../models/Ward.js';
import { Department } from '../models/Department.js';

export const categories = asyncHandler(async (_req, res) => {
  const result = await Category.find({ isActive: true }).select('name code description icon departmentId defaultPriority slaHours').sort({ name: 1 }).lean();
  return new ApiResponse(HTTP_STATUS.OK, result, 'Categories retrieved.').send(res);
});

export const wards = asyncHandler(async (_req, res) => {
  const result = await Ward.find({ isActive: true }).select('name wardNumber zone').sort({ wardNumber: 1 }).lean();
  return new ApiResponse(HTTP_STATUS.OK, result, 'Wards retrieved.').send(res);
});

export const departments = asyncHandler(async (_req, res) => {
  const result = await Department.find({ isActive: true }).select('name code description').sort({ name: 1 }).lean();
  return new ApiResponse(HTTP_STATUS.OK, result, 'Departments retrieved.').send(res);
});

export default { categories, wards, departments };
