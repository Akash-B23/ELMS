import { Router, type NextFunction, type Request, type Response } from 'express';
import { authenticate, resolveTenant } from '../../middleware/auth.js';
import { sendSuccess } from '../../utils/response.js';
import { getEmployeeDashboard } from './dashboard.service.js';

export const dashboardRouter = Router();

dashboardRouter.use(authenticate, resolveTenant);

dashboardRouter.get('/employee', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await getEmployeeDashboard(req.auth!);
    sendSuccess(res, data);
  } catch (err) {
    next(err);
  }
});
