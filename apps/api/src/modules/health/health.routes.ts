import { Router, type Request, type Response } from 'express';
import { prisma } from '../../config/prisma.js';
import { getRedis } from '../../config/redis.js';
import { sendSuccess } from '../../utils/response.js';

export const healthRouter = Router();

healthRouter.get('/', (_req: Request, res: Response) => {
  sendSuccess(res, { status: 'ok', service: 'elms-api', timestamp: new Date().toISOString() });
});

healthRouter.get('/ready', async (_req: Request, res: Response) => {
  const checks: { database: string; redis: string } = {
    database: 'down',
    redis: 'down',
  };

  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.database = 'up';
  } catch {
    checks.database = 'down';
  }

  try {
    const redis = getRedis();
    if (redis.status === 'wait') {
      await redis.connect();
    }
    const pong = await redis.ping();
    checks.redis = pong === 'PONG' ? 'up' : 'down';
  } catch {
    checks.redis = 'down';
  }

  const allReady = checks.database === 'up' && checks.redis === 'up';
  res.status(allReady ? 200 : 503).json({
    success: allReady,
    data: {
      status: allReady ? 'ready' : 'degraded',
      checks,
    },
  });
});
