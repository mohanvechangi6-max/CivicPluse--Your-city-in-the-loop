import multer from 'multer';
import { ApiError } from '../utils/ApiError.js';
import { HTTP_STATUS } from '../constants/index.js';

// Memory storage keeps file buffers available for EXIF extraction and Cloudinary streaming
const storage = multer.memoryStorage();

const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];

const fileFilter = (req, file, cb) => {
  if (allowedMimeTypes.includes(file.mimetype.toLowerCase())) {
    cb(null, true);
  } else {
    cb(
      new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        `Unsupported file type: ${file.mimetype}. Allowed types: JPG, PNG, WEBP.`
      ),
      false
    );
  }
};

export const uploadPhotos = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB max per file
    files: 5,                  // Max 5 files
  },
  fileFilter,
});

export const handleUploadError = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return next(
        new ApiError(HTTP_STATUS.BAD_REQUEST, 'File size exceeds maximum allowed limit of 5 MB.')
      );
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return next(
        new ApiError(HTTP_STATUS.BAD_REQUEST, 'Maximum photo limit exceeded (maximum 5 photos allowed).')
      );
    }
    if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      return next(
        new ApiError(HTTP_STATUS.BAD_REQUEST, `Unexpected file field: ${err.field}. Use 'photos' field.`)
      );
    }
    return next(new ApiError(HTTP_STATUS.BAD_REQUEST, `Upload error: ${err.message}`));
  }
  next(err);
};

export default {
  uploadPhotos,
  handleUploadError,
};
