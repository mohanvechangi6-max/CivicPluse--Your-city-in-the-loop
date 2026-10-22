import jwt from 'jsonwebtoken';
import { User } from '../models/User.js';
import { Department } from '../models/Department.js';
import { Ward } from '../models/Ward.js';
import { ROLES, HTTP_STATUS } from '../constants/index.js';
import { ApiError } from '../utils/ApiError.js';
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  hashToken,
  generateEmailVerificationToken,
  verifyEmailVerificationToken,
  generatePasswordResetToken,
  verifyPasswordResetToken,
} from '../utils/token.util.js';
import emailService from './email.service.js';
import logger from '../config/logger.js';

export const registerCitizen = async ({ name, email, password, phone, wardId }) => {
  const existingUser = await User.findOne({ email });
  if (existingUser) {
    throw new ApiError(HTTP_STATUS.CONFLICT, 'An account with this email address already exists.');
  }

  if (wardId) {
    const wardExists = await Ward.findById(wardId);
    if (!wardExists) {
      throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Specified ward does not exist.');
    }
  }

  const user = await User.create({
    name,
    email,
    passwordHash: password, // Will be hashed by pre-save hook
    phone,
    role: ROLES.CITIZEN,
    wardId: wardId || null,
    isVerified: false,
  });

  // Generate verification token and dispatch email
  const verificationToken = generateEmailVerificationToken(user);
  await emailService.sendVerificationEmail(user, verificationToken);

  return { user, verificationToken };
};

export const registerOfficer = async ({ name, email, password, phone, departmentId, wardId }) => {
  const existingUser = await User.findOne({ email });
  if (existingUser) {
    throw new ApiError(HTTP_STATUS.CONFLICT, 'An account with this email address already exists.');
  }

  const [dept, ward] = await Promise.all([
    Department.findById(departmentId),
    Ward.findById(wardId),
  ]);

  if (!dept) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Department not found.');
  }
  if (!ward) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Ward not found.');
  }

  const officer = await User.create({
    name,
    email,
    passwordHash: password, // Hashed by hook
    phone,
    role: ROLES.OFFICER,
    departmentId,
    wardId,
    isVerified: true, // Officer created by admin is pre-verified
    isActive: true,
  });

  return officer;
};

export const login = async ({ email, password }) => {
  const user = await User.findOne({ email }).select('+passwordHash +refreshTokenHash');
  if (!user) {
    throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid email or password.');
  }

  if (!user.isActive) {
    throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Account is deactivated. Please contact support.');
  }

  const isPasswordValid = await user.comparePassword(password);
  if (!isPasswordValid) {
    throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid email or password.');
  }

  // Issue tokens
  const accessToken = generateAccessToken(user);
  const refreshToken = generateRefreshToken(user);

  // Store hashed refresh token for rotation
  user.refreshTokenHash = hashToken(refreshToken);
  await user.save({ validateBeforeSave: false });

  return {
    user,
    accessToken,
    refreshToken,
  };
};

export const rotateRefreshToken = async (incomingRefreshToken) => {
  if (!incomingRefreshToken) {
    throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Refresh token required.');
  }

  let decoded;
  try {
    decoded = verifyRefreshToken(incomingRefreshToken);
  } catch {
    throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid or expired refresh token.');
  }

  const user = await User.findById(decoded.id).select('+refreshTokenHash +passwordHash');
  if (!user) {
    throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'User belonging to refresh token not found.');
  }

  // Check reuse or invalidation
  const isMatch = user.compareRefreshToken(incomingRefreshToken);
  if (!isMatch) {
    // Possible token theft / reuse! Invalidate all refresh tokens for this user
    user.refreshTokenHash = null;
    await user.save({ validateBeforeSave: false });
    logger.warn(`Potential token theft detected for user ID: ${user._id}. All sessions revoked.`);
    throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Invalid refresh token. Session terminated for security.');
  }

  // Rotate: generate fresh pair
  const newAccessToken = generateAccessToken(user);
  const newRefreshToken = generateRefreshToken(user);

  user.refreshTokenHash = hashToken(newRefreshToken);
  await user.save({ validateBeforeSave: false });

  return {
    accessToken: newAccessToken,
    refreshToken: newRefreshToken,
  };
};

export const logout = async (userId) => {
  if (userId) {
    await User.findByIdAndUpdate(userId, { refreshTokenHash: null });
  }
  return true;
};

export const verifyEmail = async (token) => {
  let decoded;
  try {
    decoded = verifyEmailVerificationToken(token);
  } catch {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid or expired verification token.');
  }

  const user = await User.findById(decoded.id);
  if (!user) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'User not found.');
  }

  if (user.isVerified) {
    return { user, message: 'Email is already verified.' };
  }

  user.isVerified = true;
  await user.save({ validateBeforeSave: false });

  return { user, message: 'Email verified successfully.' };
};

export const resendVerification = async (email) => {
  const user = await User.findOne({ email });
  if (!user) {
    // Avoid user enumeration
    return { message: 'If an account exists with this email, a verification link has been sent.' };
  }

  if (user.isVerified) {
    return { message: 'This account email is already verified.' };
  }

  const verificationToken = generateEmailVerificationToken(user);
  await emailService.sendVerificationEmail(user, verificationToken);

  return { message: 'Verification email sent successfully.', verificationToken };
};

export const forgotPassword = async (email) => {
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user) {
    // Always return benign message to prevent email enumeration attacks
    return { message: 'If the email exists, a password reset link has been dispatched.' };
  }

  const resetToken = generatePasswordResetToken(user);
  await emailService.sendPasswordResetEmail(user, resetToken);

  return {
    message: 'If the email exists, a password reset link has been dispatched.',
    resetToken, // Included for testing convenience
  };
};

export const resetPassword = async ({ token, newPassword }) => {
  const decoded = jwt.decode(token);
  if (!decoded || !decoded.id) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Malformed or invalid reset token.');
  }

  // Find user by decoding id
  const user = await User.findById(decoded.id).select('+passwordHash');
  if (!user) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'User not found or token expired.');
  }

  // Strict cryptographic validation with password hash version check
  try {
    verifyPasswordResetToken(token, user);
  } catch (err) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, err.message || 'Invalid or expired reset token.');
  }

  user.passwordHash = newPassword;
  user.refreshTokenHash = null; // Revoke all active sessions
  await user.save();

  return { message: 'Password has been reset successfully. Please log in with your new password.' };
};

export const changePassword = async (userId, { currentPassword, newPassword }) => {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'User not found.');
  }

  const isMatch = await user.comparePassword(currentPassword);
  if (!isMatch) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Current password does not match.');
  }

  user.passwordHash = newPassword;
  user.refreshTokenHash = null; // Clear refresh token on password change
  await user.save();

  return { message: 'Password changed successfully.' };
};

export const getProfile = async (userId) => {
  const user = await User.findById(userId)
    .populate('wardId', 'name wardNumber zone')
    .populate('departmentId', 'name code description');

  if (!user) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, 'User profile not found.');
  }
  return user;
};

export const updateProfile = async (userId, updateData) => {
  const allowedFields = ['name', 'phone', 'wardId', 'notificationPrefs', 'avatar'];
  const updatePayload = {};

  allowedFields.forEach((field) => {
    if (updateData[field] !== undefined) {
      updatePayload[field] = updateData[field];
    }
  });

  if (updateData.deviceToken) {
    updatePayload.$addToSet = { deviceTokens: updateData.deviceToken };
  }

  const user = await User.findByIdAndUpdate(userId, updatePayload, {
    new: true,
    runValidators: true,
  })
    .populate('wardId', 'name wardNumber zone')
    .populate('departmentId', 'name code description');

  return user;
};

export default {
  registerCitizen,
  registerOfficer,
  login,
  rotateRefreshToken,
  logout,
  verifyEmail,
  resendVerification,
  forgotPassword,
  resetPassword,
  changePassword,
  getProfile,
  updateProfile,
};
