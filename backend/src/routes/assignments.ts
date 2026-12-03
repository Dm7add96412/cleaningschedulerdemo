import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/middleware';
import { asyncHandler } from '../lib/asyncHandler';
import { id, idParams } from '../lib/validation';
import { clearAssignments, removeAssignment } from '../services/assignments';

/** A month of every location's shifts is a few hundred; this leaves room for more. */
const MAX_SHIFTS = 2000;

const clearBody = z.object({
  shiftIds: z.array(id).min(1).max(MAX_SHIFTS),
  employeeIds: z.array(id).min(1).max(500).optional(),
});

/** `today` and `time` are given so that tests can fix the clock. */
export function createAssignmentsRouter(today: () => string, time: () => string): Router {
  const router = Router();
  const managerOnly = [requireAuth, requireRole('manager')];

  /** Takes people off the shifts the manager sees, except those that have started. */
  router.post(
    '/clear',
    managerOnly,
    asyncHandler(async (req, res) => {
      res.json({ clearedShifts: await clearAssignments(clearBody.parse(req.body), today(), time()) });
    }),
  );

  router.delete(
    '/:id',
    managerOnly,
    asyncHandler(async (req, res) => {
      await removeAssignment(idParams.parse(req.params).id);
      res.sendStatus(204);
    }),
  );

  return router;
}
