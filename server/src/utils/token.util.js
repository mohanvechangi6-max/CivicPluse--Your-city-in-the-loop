import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import env from '../config/env.js';

export const generateAccessToken = (user) => {
  return jwt.sign(
    {
      id: user._id.toString(),
      email: user.email,
      role: user.role,
      wardId: user.wardId ? user.wardId.toString() : null,
      departmentId: user.departmentId ? user.departmentId.toString() : null,
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES_IN }
  );
};

export const generateRefreshToken = (user) => {
  return jwt.sign(
    {
      id: user._id.toString(),
      type: 'refresh',
      jti: crypto.randomBytes(16).toString('hex'), // Unique token identifier preventing collision
    },
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_EXPIRES_IN }
  );
};

export const verifyAccessToken = (token) => {
  return jwt.verify(token, env.JWT_ACCESS_SECRET);
};

export const verifyRefreshToken = (token) => {
  return jwt.verify(token, env.JWT_REFRESH_SECRET);
};

export const hashToken = (token) => {
  return crypto.createHash('sha256').update(token).digest('hex');
};

export const generateEmailVerificationToken = (user) => {
  return jwt.sign(
    {
      id: user._id.toString(),
      email: user.email,
      purpose: 'email_verification',
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: '24h' }
  );
};

export const verifyEmailVerificationToken = (token) => {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);
  if (decoded.purpose !== 'email_verification') {
    throw new Error('Invalid token purpose');
  }
  return decoded;
};

export const generatePasswordResetToken = (user) => {
  const hashVersion = user.passwordHash ? user.passwordHash.slice(-10) : 'default';
  return jwt.sign(
    {
      id: user._id.toString(),
      email: user.email,
      v: hashVersion,
      purpose: 'password_reset',
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: '1h' }
  );
};

export const verifyPasswordResetToken = (token, user) => {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);
  if (decoded.purpose !== 'password_reset') {
    throw new Error('Invalid token purpose');
  }
  const currentHashVersion = user.passwordHash ? user.passwordHash.slice(-10) : 'default';
  if (decoded.v !== currentHashVersion) {
    throw new Error('Password reset token has already been used or invalidated');
  }
  return decoded;
};

export const getRefreshTokenCookieOptions = () => ({
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: 'lax',
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days in ms
  path: '/',
});

export default {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  hashToken,
  generateEmailVerificationToken,
  verifyEmailVerificationToken,
  generatePasswordResetToken,
  verifyPasswordResetToken,
  getRefreshTokenCookieOptions,
};
