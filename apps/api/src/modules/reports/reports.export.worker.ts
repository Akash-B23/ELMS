import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { processExportJobById } from './reports.service.js';

export const REPORT_EXPORT_QUEUE_NAME = 'reports.export';

let exportConnection: Redis | null = null;
let exportQueue: Queue | null = null;
let exportWorker: Worker | null = null;
let queueReady = false;

export function isReportExportQueueReady(): boolean {
  return queueReady && exportQueue !== null;
}

export async function initReportExportQueue(): Promise<void> {
  if (env.NODE_ENV === 'test' || exportQueue) return;
  try {
    exportConnection = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
    exportConnection.on('error', (err) => {
      logger.warn({ err: err.message }, 'BullMQ Report Export Redis connection warning');
    });
    await exportConnection.connect();
    exportQueue = new Queue(REPORT_EXPORT_QUEUE_NAME, {
      connection: exportConnection,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: 200,
        removeOnFail: 500,
      },
    });
    queueReady = true;
    logger.info('Report export BullMQ queue initialized (producer-only)');
  } catch (err) {
    queueReady = false;
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'Redis unavailable; report export BullMQ queue disabled (sync fallback active)',
    );
  }
}

export async function startReportExportWorker(): Promise<void> {
  if (env.NODE_ENV === 'test' || exportWorker) return;

  try {
    exportConnection = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
    exportConnection.on('error', (err) => {
      logger.warn({ err: err.message }, 'BullMQ Report Export Redis connection warning');
    });

    await exportConnection.connect();

    exportQueue = new Queue(REPORT_EXPORT_QUEUE_NAME, {
      connection: exportConnection,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: 200,
        removeOnFail: 500,
      },
    });

    exportWorker = new Worker<{ exportJobId: string }>(
      REPORT_EXPORT_QUEUE_NAME,
      async (job) => {
        return processExportJobById(job.data.exportJobId);
      },
      {
        connection: exportConnection,
        concurrency: 3,
      },
    );

    exportWorker.on('failed', (job, err) => {
      logger.warn(
        { jobId: job?.id, exportJobId: job?.data?.exportJobId, err: err.message },
        'Report export job attempt failed',
      );
    });

    queueReady = true;
    logger.info('Report export BullMQ worker started (queue: reports.export)');
  } catch (err) {
    queueReady = false;
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'Redis unavailable; report export BullMQ worker disabled (sync fallback active)',
    );
  }
}

export async function enqueueReportExportJob(exportJobId: string): Promise<boolean> {
  if (!exportQueue || !queueReady) return false;
  try {
    await exportQueue.add(
      'generate-report',
      { exportJobId },
      { jobId: `report-export-${exportJobId}` },
    );
    return true;
  } catch (err) {
    logger.warn(
      { exportJobId, err: err instanceof Error ? err.message : String(err) },
      'Failed to enqueue report export job',
    );
    return false;
  }
}

export async function closeReportExportWorker(): Promise<void> {
  queueReady = false;
  await Promise.allSettled([
    exportWorker?.close(),
    exportQueue?.close(),
    exportConnection?.quit(),
  ]);
  exportWorker = null;
  exportQueue = null;
  exportConnection = null;
}
