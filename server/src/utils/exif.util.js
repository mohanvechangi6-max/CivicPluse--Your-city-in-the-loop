import exifr from 'exifr';
import logger from '../config/logger.js';

/**
 * Extracts GPS latitude & longitude from image files using EXIF metadata
 * @param {Array<Express.Multer.File>} files - Multer file array
 * @returns {Promise<{ latitude: number, longitude: number } | null>}
 */
export const extractGpsFromFiles = async (files = []) => {
  if (!files || files.length === 0) return null;

  for (const file of files) {
    if (!file.buffer) continue;
    try {
      const gps = await exifr.gps(file.buffer);
      if (
        gps &&
        typeof gps.latitude === 'number' &&
        typeof gps.longitude === 'number'
      ) {
        logger.debug(
          `Extracted EXIF GPS from ${file.originalname}: [${gps.longitude}, ${gps.latitude}]`
        );
        return {
          latitude: gps.latitude,
          longitude: gps.longitude,
        };
      }
    } catch (err) {
      // Non-critical: image might not have EXIF or parser skipped
      logger.debug(`Could not read EXIF from ${file.originalname}: ${err.message}`);
    }
  }

  return null;
};

/**
 * Resolves final latitude and longitude from request body or uploaded EXIF data
 * @param {object} body - Request body
 * @param {Array<Express.Multer.File>} files - Multer files
 * @returns {Promise<{ latitude: number, longitude: number }>}
 */
export const resolveCoordinates = async (body, files = []) => {
  let lat = body.latitude !== undefined ? parseFloat(body.latitude) : undefined;
  let lng = body.longitude !== undefined ? parseFloat(body.longitude) : undefined;

  // Also support location[coordinates] or coordinates array
  if ((lat === undefined || lng === undefined) && body['location.coordinates']) {
    try {
      const coords = typeof body['location.coordinates'] === 'string'
        ? JSON.parse(body['location.coordinates'])
        : body['location.coordinates'];
      if (Array.isArray(coords) && coords.length === 2) {
        lng = parseFloat(coords[0]);
        lat = parseFloat(coords[1]);
      }
    } catch {
      // Ignore JSON parse error, fallback to EXIF
    }
  }

  // If still missing, attempt to extract from uploaded photo EXIF
  if ((lat === undefined || isNaN(lat)) || (lng === undefined || isNaN(lng))) {
    const exifGps = await extractGpsFromFiles(files);
    if (exifGps) {
      lat = exifGps.latitude;
      lng = exifGps.longitude;
    }
  }

  return { latitude: lat, longitude: lng };
};

export default {
  extractGpsFromFiles,
  resolveCoordinates,
};
