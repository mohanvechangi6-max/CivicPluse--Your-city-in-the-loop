import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { ApiError } from '../utils/ApiError.js';
import { HTTP_STATUS } from '../constants/index.js';
import env from '../config/env.js';
import logger from '../config/logger.js';

export const notFoundHandler = (req, res, next) => {
  const error = new ApiError(HTTP_STATUS.NOT_FOUND, `Route not found: ${req.method} ${req.originalUrl}`);
  next(error);
};

export const errorHandler = (err, req, res, _next) => {
  let error = err;

  // If error is not an instance of ApiError, convert it
  if (!(error instanceof ApiError)) {
    // Mongoose bad ObjectId / CastError
    if (error instanceof mongoose.Error.CastError) {
      const message = `Invalid ${error.path}: ${error.value}`;
      error = new ApiError(HTTP_STATUS.BAD_REQUEST, message);
    }
    // Mongoose validation error
    else if (error instanceof mongoose.Error.ValidationError) {
      const errors = Object.values(error.errors).map((el) => ({
        field: el.path,
        message: el.message,
      }));
      error = new ApiError(HTTP_STATUS.BAD_REQUEST, 'Validation Error', errors);
    }
    // MongoDB duplicate key error (code 11000)
    else if (error.code === 11000) {
      const field = Object.keys(error.keyValue || {})[0] || 'field';
      const message = `Duplicate value for ${field}. Please use another value!`;
      error = new ApiError(HTTP_STATUS.CONFLICT, message);
    }
    // Zod validation error
    else if (error instanceof ZodError) {
      const errors = error.errors.map((e) => ({
        field: e.path.join('.'),
        message: e.message,
      }));
      error = new ApiError(HTTP_STATUS.UNPROCESSABLE_ENTITY, 'Validation Failed', errors);
    }
    // JWT errors
    else if (error.name === 'JsonWebTokenError') {
      error = new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid token. Please log in again.');
    } else if (error.name === 'TokenExpiredError') {
      error = new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Token expired. Please log in again.');
    }
    // Unknown server error
    else {
      const statusCode = error.statusCode || HTTP_STATUS.INTERNAL_SERVER_ERROR;
      const message = error.message || 'Internal Server Error';
      error = new ApiError(statusCode, message, [], err.stack);
    }
  }

  const statusCode = error.statusCode || HTTP_STATUS.INTERNAL_SERVER_ERROR;
  const response = {
    success: false,
    message: error.message,
    ...(error.errors && error.errors.length > 0 && { errors: error.errors }),
    ...(env.NODE_ENV === 'development' && { stack: error.stack }),
  };

  if (statusCode >= 500) {
    logger.error(`${req.method} ${req.originalUrl} - ${error.message}`, {
      stack: error.stack,
    });
  }

  return res.status(statusCode).json(response);
};

export default errorHandler;
