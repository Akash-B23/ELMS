import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { processOverdueSlaEscalations } from './workflow.service.js';

const QUEUE_NAME = 'elms-approval-sla';

let slaConnection: Redis | null = null;
let slaQueue: Queue | null = null;
let slaWorker: Worker | null = null;

export async function startSlaWorker(): Promise<void> {
  if (env.NODE_ENV === 'test' || slaWorker) return;

  try {
    slaConnection = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
    slaConnection.on('error', (err) => {
      logger.warn({ err: err.message }, 'BullMQ SLA Redis connection warning');
    });

    await slaConnection.connect();

    slaQueue = new Queue(QUEUE_NAME, { connection: slaConnection });
    await slaQueue.upsertJobScheduler(
      'check-overdue-sla',
      { every: 5 * 60 * 1000 },
      { name: 'check-overdue-sla', data: {} },
    );

    slaWorker = new Worker(
      QUEUE_NAME,
      async () => {
        const result = await processOverdueSlaEscalations();
        if (result.escalatedCount > 0 || result.autoApprovedCount > 0) {
          logger.info(result, 'Processed overdue SLA approval escalations');
        }
        return result;
      },
      { connection: slaConnection },
    );

    slaWorker.on('failed', (job, err) => {
      logger.error({ jobId: job?.id, err: err.message }, 'SLA escalation job failed');
    });

    logger.info('Approval SLA BullMQ worker started');
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'Redis unavailable; SLA background worker disabled (manual escalation endpoint remains active)',
    );
  }
}

export async function closeSlaWorker(): Promise<void> {
  await Promise.allSettled([
    slaWorker?.close(),
    slaQueue?.close(),
    slaConnection?.quit(),
  ]);
  slaWorker = null;
  slaQueue = null;
  slaConnection = null;
}
