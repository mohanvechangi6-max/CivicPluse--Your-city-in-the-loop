import { v2 as cloudinary } from 'cloudinary';
import crypto from 'crypto';
import env from './env.js';
import logger from './logger.js';

if (env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) {
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  logger.info('Cloudinary configured with provided API keys.');
} else {
  logger.info('Cloudinary running in local development simulation mode.');
}

/**
 * Uploads a buffer to Cloudinary or falls back to simulated storage in dev
 * @param {Buffer} buffer - File buffer
 * @param {string} originalname - Original file name
 * @param {string} folder - Target folder
 * @returns {Promise<{ url: string, publicId: string }>}
 */
export const uploadBufferToCloudinary = async (
  buffer,
  originalname = 'image.jpg',
  folder = env.CLOUDINARY_FOLDER
) => {
  // If real Cloudinary keys are present
  if (env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) {
    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: 'image',
          transformation: [{ quality: 'auto', fetch_format: 'auto' }],
        },
        (error, result) => {
          if (error) {
            logger.error(`Cloudinary upload failed: ${error.message}`);
            return reject(error);
          }
          resolve({
            url: result.secure_url,
            publicId: result.public_id,
          });
        }
      );
      uploadStream.end(buffer);
    });
  }

  // Development simulation: returns high-fidelity data URI or simulated CDN path
  const hash = crypto.randomBytes(8).toString('hex');
  const safeName = originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
  const simulatedPublicId = `${folder}/${hash}_${safeName}`;
  const simulatedUrl = `https://res.cloudinary.com/civicpulse-demo/image/upload/v1/${simulatedPublicId}`;

  logger.debug(`[MOCK CLOUDINARY] Uploaded buffer for ${originalname} -> ${simulatedUrl}`);

  return {
    url: simulatedUrl,
    publicId: simulatedPublicId,
  };
};

export const deleteFromCloudinary = async (publicId) => {
  if (env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) {
    try {
      await cloudinary.uploader.destroy(publicId);
      logger.info(`Deleted image from Cloudinary: ${publicId}`);
    } catch (err) {
      logger.error(`Failed to delete Cloudinary asset: ${err.message}`);
    }
  }
};

export { cloudinary };
export default {
  cloudinary,
  uploadBufferToCloudinary,
  deleteFromCloudinary,
};
