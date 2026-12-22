const { env } = require('./config/env');
const logger = require('./config/logger');
const { prisma } = require('./config/prisma');
const { createApp } = require('./app');

const app = createApp({ prisma });
const stopScheduler = app.locals.schedulerService?.startBackgroundJobs?.();

const server = app.listen(env.PORT, () => {
  logger.info('CampusPass API server started', {
    port: env.PORT,
    env: env.NODE_ENV,
    timezone: env.APP_TIMEZONE,
    databaseConfigured: Boolean(env.DATABASE_URL),
  });
});

async function shutdown(signal) {
  logger.info('Graceful shutdown initiated', { signal });
  if (typeof stopScheduler === 'function') stopScheduler();
  server.close(async () => {
    try {
      await prisma.$disconnect();
      logger.info('Database disconnected cleanly');
      process.exit(0);
    } catch (err) {
      logger.error('Error during shutdown', { err: err.message });
      process.exit(1);
    }
  });
  setTimeout(() => {
    logger.error('Forced exit after shutdown timeout');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
