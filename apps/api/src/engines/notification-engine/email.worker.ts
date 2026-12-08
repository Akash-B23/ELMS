import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { processEmailDeliveryJob } from './notification.service.js';

export const EMAIL_QUEUE_NAME = 'notifications.email';

let emailConnection: Redis | null = null;
let emailQueue: Queue | null = null;
let emailWorker: Worker | null = null;

export async function initEmailQueue(): Promise<void> {
  if (env.NODE_ENV === 'test' || emailQueue) return;
  try {
    emailConnection = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
    emailConnection.on('error', (err) => {
      logger.warn({ err: err.message }, 'BullMQ Email Redis connection warning');
    });
    await emailConnection.connect();
    emailQueue = new Queue(EMAIL_QUEUE_NAME, {
      connection: emailConnection,
      defaultJobOptions: {
        attempts: 5,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: 500,
        removeOnFail: 1000,
      },
    });
    logger.info('Notification email BullMQ queue initialized (producer-only)');
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'Redis unavailable; email BullMQ queue disabled',
    );
  }
}

export async function startEmailWorker(): Promise<void> {
  if (env.NODE_ENV === 'test' || emailWorker) return;

  try {
    emailConnection = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
    emailConnection.on('error', (err) => {
      logger.warn({ err: err.message }, 'BullMQ Email Redis connection warning');
    });

    await emailConnection.connect();

    emailQueue = new Queue(EMAIL_QUEUE_NAME, {
      connection: emailConnection,
      defaultJobOptions: {
        attempts: 5,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: 500,
        removeOnFail: 1000,
      },
    });

    emailWorker = new Worker<{ emailLogId: string }>(
      EMAIL_QUEUE_NAME,
      async (job) => {
        return processEmailDeliveryJob(job.data.emailLogId);
      },
      {
        connection: emailConnection,
        concurrency: 5,
      },
    );

    emailWorker.on('failed', (job, err) => {
      logger.warn(
        { jobId: job?.id, emailLogId: job?.data?.emailLogId, err: err.message },
        'Email delivery job attempt failed',
      );
    });

    logger.info('Notification email BullMQ worker started (queue: notifications.email)');
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'Redis unavailable; email BullMQ worker disabled',
    );
  }
}

export async function enqueueEmailJob(emailLogId: string): Promise<boolean> {
  if (!emailQueue) return false;
  try {
    await emailQueue.add(
      'send-email',
      { emailLogId },
      {
        jobId: `email-${emailLogId}`,
      },
    );
    return true;
  } catch (err) {
    logger.warn(
      { emailLogId, err: err instanceof Error ? err.message : String(err) },
      'Failed to enqueue email job',
    );
    return false;
  }
}

export async function closeEmailWorker(): Promise<void> {
  await Promise.allSettled([
    emailWorker?.close(),
    emailQueue?.close(),
    emailConnection?.quit(),
  ]);
  emailWorker = null;
  emailQueue = null;
  emailConnection = null;
}
