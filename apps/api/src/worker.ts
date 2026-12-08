import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { prisma } from './config/prisma.js';
import { closeRedis } from './config/redis.js';
import { closeSlaWorker, startSlaWorker } from './engines/approval-workflow/index.js';
import { closeEmailWorker, startEmailWorker } from './engines/notification-engine/index.js';
import {
  closeReportExportWorker,
  startReportExportWorker,
} from './modules/reports/reports.export.worker.js';

async function bootstrapWorker() {
  logger.info({ env: env.NODE_ENV }, 'Starting ELMS dedicated BullMQ worker process');
  await prisma.$queryRaw`SELECT 1`;
  await Promise.all([startSlaWorker(), startEmailWorker(), startReportExportWorker()]);
  logger.info('ELMS BullMQ workers active');
}

async function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down ELMS worker process');
  await Promise.allSettled([
    closeSlaWorker(),
    closeEmailWorker(),
    closeReportExportWorker(),
    prisma.$disconnect(),
    closeRedis(),
  ]);
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

bootstrapWorker().catch((err) => {
  logger.error({ err }, 'ELMS worker failed to start');
  process.exit(1);
});
