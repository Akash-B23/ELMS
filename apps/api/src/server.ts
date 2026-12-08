import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { prisma } from './config/prisma.js';
import { closeRedis } from './config/redis.js';
import { closeSlaWorker, startSlaWorker } from './engines/approval-workflow/index.js';
import {
  closeEmailWorker,
  initEmailQueue,
  startEmailWorker,
} from './engines/notification-engine/index.js';
import {
  closeReportExportWorker,
  initReportExportQueue,
  startReportExportWorker,
} from './modules/reports/reports.export.worker.js';
import { createApp } from './app.js';

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info(
    { port: env.PORT, env: env.NODE_ENV, workersEnabled: env.ENABLE_WORKERS },
    'ELMS API server listening',
  );
  if (env.ENABLE_WORKERS) {
    void startSlaWorker();
    void startEmailWorker();
    void startReportExportWorker();
  } else {
    void initEmailQueue();
    void initReportExportQueue();
  }
});

async function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down ELMS API server');
  server.close(async () => {
    await Promise.allSettled([
      closeSlaWorker(),
      closeEmailWorker(),
      closeReportExportWorker(),
      prisma.$disconnect(),
      closeRedis(),
    ]);
    process.exit(0);
  });
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
