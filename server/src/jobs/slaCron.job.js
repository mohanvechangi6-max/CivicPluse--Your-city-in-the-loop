import cron from 'node-cron';
import escalationService from '../services/escalation.service.js';
import logger from '../config/logger.js';

let cronTask = null;

/**
 * Initializes recurring SLA breach monitoring job running every 5 minutes
 */
export const startSlaCronJob = () => {
  // Cron expression: every 5 minutes
  const cronExpression = '*/5 * * * *';

  cronTask = cron.schedule(cronExpression, async () => {
    logger.info('⏰ Running scheduled 5-minute SLA breach detection job...');
    try {
      const result = await escalationService.runEscalationCron();
      if (result.levelsActuallyFired > 0) {
        logger.info(
          `SLA escalation cron completed: ${result.levelsActuallyFired} level(s) fired across ${result.scannedCount} breached issue(s).`
        );
      }
    } catch (err) {
      logger.error(`Error in SLA escalation cron job: ${err.message}`);
    }
  });

  logger.info(`SLA monitoring cron job scheduled with pattern: "${cronExpression}"`);
  return cronTask;
};

export const stopSlaCronJob = () => {
  if (cronTask) {
    cronTask.stop();
    logger.info('SLA cron job stopped');
  }
};

export default {
  startSlaCronJob,
  stopSlaCronJob,
};
