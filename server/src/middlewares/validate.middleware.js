import { ZodError } from 'zod';
import { ApiError } from '../utils/ApiError.js';
import { HTTP_STATUS } from '../constants/index.js';

export const validate = (schema) => (req, res, next) => {
  try {
    const parsed = schema.parse({
      body: req.body,
      query: req.query,
      params: req.params,
    });

    // Replace req.body with parsed/sanitized body
    if (parsed.body) {
      req.body = parsed.body;
    }
    next();
  } catch (err) {
    if (err instanceof ZodError) {
      const formattedErrors = err.errors.map((e) => ({
        field: e.path.filter((p) => p !== 'body').join('.'),
        message: e.message,
      }));
      return next(
        new ApiError(HTTP_STATUS.UNPROCESSABLE_ENTITY, 'Validation error', formattedErrors)
      );
    }
    next(err);
  }
};

export default validate;
