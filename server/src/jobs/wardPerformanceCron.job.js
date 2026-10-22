import cron from 'node-cron';
import analyticsService from '../services/analytics.service.js';
import logger from '../config/logger.js';

let cronTask = null;

export const startWardPerformanceCronJob = () => {
  cronTask = cron.schedule('0 2 * * *', async () => {
    try {
      const result = await analyticsService.snapshotMonthlyWardStats();
      logger.info(`Ward performance snapshot complete: ${result.wardCount} ward(s) for ${result.month.toISOString().slice(0, 7)}.`);
    } catch (err) {
      logger.error(`Ward performance snapshot failed: ${err.message}`);
    }
  }, { timezone: 'Asia/Kolkata' });
  logger.info('Ward performance snapshot job scheduled daily at 02:00 Asia/Kolkata.');
  return cronTask;
};

export const stopWardPerformanceCronJob = () => {
  if (cronTask) {
    cronTask.stop();
    cronTask = null;
  }
};

export default { startWardPerformanceCronJob, stopWardPerformanceCronJob };
