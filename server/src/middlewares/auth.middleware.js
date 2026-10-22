import { ApiError } from '../utils/ApiError.js';
import { HTTP_STATUS, ROLES } from '../constants/index.js';
import { verifyAccessToken } from '../utils/token.util.js';
import { User } from '../models/User.js';

export const authenticate = async (req, res, next) => {
  try {
    let token = null;

    // Check Authorization header: Bearer <token>
    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith('Bearer ')
    ) {
      token = req.headers.authorization.split(' ')[1];
    } else if (req.cookies?.accessToken) {
      token = req.cookies.accessToken;
    }

    if (!token) {
      return next(
        new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authentication required. Please log in.')
      );
    }

    // Verify token
    const decoded = verifyAccessToken(token);
    if (!decoded?.id || decoded.purpose || decoded.type) {
      return next(new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid access token. Please log in again.'));
    }

    // Retrieve active user
    const user = await User.findById(decoded.id).select('+passwordHash');
    if (!user) {
      return next(
        new ApiError(HTTP_STATUS.UNAUTHORIZED, 'The user belonging to this token no longer exists.')
      );
    }

    if (!user.isActive) {
      return next(
        new ApiError(HTTP_STATUS.FORBIDDEN, 'Your account has been deactivated. Please contact support.')
      );
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return next(
        new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Access token expired. Please refresh your session.')
      );
    }
    return next(
      new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid access token. Please log in again.')
    );
  }
};

export const optionalAuthenticate = async (req, res, next) => {
  try {
    const authorization = req.headers.authorization;
    const token = authorization?.startsWith('Bearer ')
      ? authorization.slice(7)
      : req.cookies?.accessToken;
    if (!token) return next();
    const decoded = verifyAccessToken(token);
    if (!decoded?.id || decoded.purpose || decoded.type) {
      return next(new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid access token. Please log in again.'));
    }
    const user = await User.findById(decoded.id);
    if (!user || !user.isActive) {
      return next(new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid access token. Please log in again.'));
    }
    req.user = user;
    return next();
  } catch (error) {
    return next(new ApiError(HTTP_STATUS.UNAUTHORIZED, error.name === 'TokenExpiredError' ? 'Access token expired. Please refresh your session.' : 'Invalid access token. Please log in again.'));
  }
};

export const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return next(
        new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authentication required.')
      );
    }

    if (!roles.includes(req.user.role)) {
      return next(
        new ApiError(
          HTTP_STATUS.FORBIDDEN,
          `Access denied. Role '${req.user.role}' is not authorized to access this resource.`
        )
      );
    }

    next();
  };
};

export const checkOwnership = (
  ResourceModel,
  idParam = 'id',
  ownerField = 'reporterId'
) => {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return next(
          new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authentication required.')
        );
      }

      // Admins bypass ownership check
      if (req.user.role === ROLES.ADMIN) {
        return next();
      }

      const resourceId = req.params[idParam];
      const resource = await ResourceModel.findById(resourceId);

      if (!resource) {
        return next(
          new ApiError(HTTP_STATUS.NOT_FOUND, 'Requested resource not found.')
        );
      }

      const ownerId = resource[ownerField]?.toString();
      const currentUserId = req.user._id.toString();

      if (ownerId !== currentUserId) {
        return next(
          new ApiError(
            HTTP_STATUS.FORBIDDEN,
            'You do not have permission to modify or access this resource.'
          )
        );
      }

      req.resource = resource;
      next();
    } catch (err) {
      next(err);
    }
  };
};

export default {
  authenticate,
  optionalAuthenticate,
  authorize,
  checkOwnership,
};
