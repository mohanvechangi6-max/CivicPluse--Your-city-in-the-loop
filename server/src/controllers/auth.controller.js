import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS } from '../constants/index.js';
import authService from '../services/auth.service.js';
import { getRefreshTokenCookieOptions } from '../utils/token.util.js';
import { AuditLog } from '../models/AuditLog.js';

export const register = asyncHandler(async (req, res) => {
  const result = await authService.registerCitizen(req.body);
  return new ApiResponse(
    HTTP_STATUS.CREATED,
    result,
    'Registration successful. Verification email has been sent.'
  ).send(res);
});

export const registerOfficer = asyncHandler(async (req, res) => {
  const officer = await authService.registerOfficer(req.body);
  await AuditLog.create({
    userId: req.user._id,
    action: 'ADMIN_OFFICER_CREATE',
    resource: 'User',
    resourceId: officer._id,
    ipAddress: req.ip,
    userAgent: req.get('user-agent') || '',
    changes: { before: null, after: officer.toJSON() },
  });
  return new ApiResponse(
    HTTP_STATUS.CREATED,
    officer,
    'Officer registered successfully.'
  ).send(res);
});

export const login = asyncHandler(async (req, res) => {
  const { user, accessToken, refreshToken } = await authService.login(req.body);

  // Set secure httpOnly cookie with 7-day lifespan
  res.cookie('refreshToken', refreshToken, getRefreshTokenCookieOptions());

  return new ApiResponse(
    HTTP_STATUS.OK,
    { user, accessToken },
    'Login successful.'
  ).send(res);
});

export const refreshToken = asyncHandler(async (req, res) => {
  const incomingToken = req.cookies?.refreshToken || req.body?.refreshToken;
  const { accessToken, refreshToken: newRefreshToken } =
    await authService.rotateRefreshToken(incomingToken);

  res.cookie('refreshToken', newRefreshToken, getRefreshTokenCookieOptions());

  return new ApiResponse(
    HTTP_STATUS.OK,
    { accessToken },
    'Tokens rotated successfully.'
  ).send(res);
});

export const logout = asyncHandler(async (req, res) => {
  await authService.logout(req.user?._id);
  res.clearCookie('refreshToken', {
    httpOnly: true,
    secure: false,
    sameSite: 'lax',
    path: '/',
  });
  return new ApiResponse(
    HTTP_STATUS.OK,
    null,
    'Logged out successfully.'
  ).send(res);
});

export const verifyEmail = asyncHandler(async (req, res) => {
  const result = await authService.verifyEmail(req.body.token);
  return new ApiResponse(HTTP_STATUS.OK, result.user, result.message).send(res);
});

export const resendVerification = asyncHandler(async (req, res) => {
  const result = await authService.resendVerification(req.body.email);
  return new ApiResponse(HTTP_STATUS.OK, result, result.message).send(res);
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const result = await authService.forgotPassword(req.body.email);
  return new ApiResponse(HTTP_STATUS.OK, result, result.message).send(res);
});

export const resetPassword = asyncHandler(async (req, res) => {
  const result = await authService.resetPassword(req.body);
  return new ApiResponse(HTTP_STATUS.OK, null, result.message).send(res);
});

export const changePassword = asyncHandler(async (req, res) => {
  const result = await authService.changePassword(req.user._id, req.body);
  return new ApiResponse(HTTP_STATUS.OK, null, result.message).send(res);
});

export const getMe = asyncHandler(async (req, res) => {
  const user = await authService.getProfile(req.user._id);
  return new ApiResponse(HTTP_STATUS.OK, user, 'Current user profile retrieved.').send(res);
});

export const updateMe = asyncHandler(async (req, res) => {
  const updatedUser = await authService.updateProfile(req.user._id, req.body);
  return new ApiResponse(HTTP_STATUS.OK, updatedUser, 'Profile updated successfully.').send(res);
});

export default {
  register,
  registerOfficer,
  login,
  refreshToken,
  logout,
  verifyEmail,
  resendVerification,
  forgotPassword,
  resetPassword,
  changePassword,
  getMe,
  updateMe,
};
