import { startSlaCronJob, stopSlaCronJob } from './slaCron.job.js';
import logger from '../config/logger.js';
import { startWardPerformanceCronJob, stopWardPerformanceCronJob } from './wardPerformanceCron.job.js';

export const startAllJobs = () => {
  logger.info('Initializing application background scheduled jobs...');
  startSlaCronJob();
  startWardPerformanceCronJob();
};

export const stopAllJobs = () => {
  stopSlaCronJob();
  stopWardPerformanceCronJob();
};

export default {
  startAllJobs,
  stopAllJobs,
};
