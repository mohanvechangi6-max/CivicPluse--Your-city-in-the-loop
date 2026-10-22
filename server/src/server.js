import http from 'http';
import app from './app.js';
import env from './config/env.js';
import logger from './config/logger.js';
import { connectDB, disconnectDB } from './config/db.js';
import { initSocket } from './sockets/index.js';
import { startAllJobs, stopAllJobs } from './jobs/index.js';

const server = http.createServer(app);

// Attach Socket.io to HTTP Server
const io = initSocket(server);

// Store io instance on app for access in controllers if needed
app.set('io', io);

let isShuttingDown = false;

const startServer = async () => {
  try {
    // Attempt database connection
    try {
      await connectDB();
    } catch (dbErr) {
      logger.warn(`Initial MongoDB connection failed: ${dbErr.message}. Server starting in degraded mode.`);
    }

    server.listen(env.PORT, () => {
      logger.info(`🚀 Server running in ${env.NODE_ENV} mode on port ${env.PORT}`);
      logger.info(`📡 Health check available at: http://localhost:${env.PORT}/api/v1/health`);
      logger.info(`🔌 Socket.io initialized and listening for events`);

      // Start background cron jobs
      startAllJobs();
    });
  } catch (error) {
    logger.error(`Failed to start server: ${error.message}`);
    process.exit(1);
  }
};

const gracefulShutdown = async (signal) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.info(`Received ${signal}. Gracefully shutting down...`);
  stopAllJobs();

  server.close(async () => {
    logger.info('HTTP server closed');
    try {
      await disconnectDB();
      logger.info('Process termination complete');
      process.exit(0);
    } catch (err) {
      logger.error(`Error during graceful shutdown: ${err.message}`);
      process.exit(1);
    }
  });

  // Force shutdown after timeout
  setTimeout(() => {
    logger.error('Forced shutdown due to timeout');
    process.exit(1);
  }, 10000);
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception:', err);
  gracefulShutdown('uncaughtException');
});

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Rejection at Promise:', reason);
});

startServer();

export { server, io };
