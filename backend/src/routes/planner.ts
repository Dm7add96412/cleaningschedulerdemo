import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/middleware';
import { asyncHandler } from '../lib/asyncHandler';
import { calendarDate } from '../lib/validation';
import { isWholePeriod, plannerPeriods, previewPlan } from '../services/planner';

const periodBody = z
  .object({ from: calendarDate, to: calendarDate })
  .refine(isWholePeriod, { message: 'must be a whole week (Monday to Sunday) or a whole month', path: ['to'] });

/** `today` is given so that tests can fix the date. */
export function createPlannerRouter(today: () => string): Router {
  const router = Router();
  const managerOnly = [requireAuth, requireRole('manager')];

  router.get(
    '/periods',
    managerOnly,
    asyncHandler(async (_req, res) => {
      res.json(await plannerPeriods(today()));
    }),
  );

  router.post(
    '/preview',
    managerOnly,
    asyncHandler(async (req, res) => {
      res.json(await previewPlan(periodBody.parse(req.body), today()));
    }),
  );

  return router;
}
