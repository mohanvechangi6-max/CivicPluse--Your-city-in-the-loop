import mongoose from 'mongoose';
import env from './env.js';
import logger from './logger.js';
import * as models from '../models/index.js';

const createIndexes = async () => {
  await mongoose.connect(env.MONGODB_URI, { autoIndex: false, serverSelectionTimeoutMS: 10000 });
  try {
    for (const model of Object.values(models)) {
      await model.createIndexes();
      logger.info(`Indexes confirmed for ${model.modelName}`);
    }
  } finally {
    await mongoose.disconnect();
  }
};

createIndexes().catch((error) => {
  logger.error(`Index creation failed: ${error.message}`);
  process.exitCode = 1;
});
