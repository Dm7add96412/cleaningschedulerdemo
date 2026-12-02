import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/middleware';
import { asyncHandler } from '../lib/asyncHandler';
import { id } from '../lib/validation';
import { applySwap, suggestSwaps } from '../services/swaps';

const suggestQuery = z.object({ employeeId: z.coerce.number().pipe(id), shiftId: z.coerce.number().pipe(id) });
/** Without `takeShiftId`, a hand-over. */
const swapBody = z.object({ employeeId: id, giveShiftId: id, otherEmployeeId: id, takeShiftId: id.optional() });

/** `today` is given so that tests can fix the date. */
export function createSwapsRouter(today: () => string): Router {
  const router = Router();
  const managerOnly = [requireAuth, requireRole('manager')];

  router.get(
    '/',
    managerOnly,
    asyncHandler(async (req, res) => {
      const { employeeId, shiftId } = suggestQuery.parse(req.query);
      res.json(await suggestSwaps(employeeId, shiftId, today()));
    }),
  );

  router.post(
    '/',
    managerOnly,
    asyncHandler(async (req, res) => {
      res.status(201).json(await applySwap(swapBody.parse(req.body), today()));
    }),
  );

  return router;
}
