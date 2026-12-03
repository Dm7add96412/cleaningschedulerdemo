import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/middleware';
import { asyncHandler } from '../lib/asyncHandler';
import { addDays } from '../lib/dates';
import { calendarDate, id, idParams } from '../lib/validation';
import { clearAssignments, removeAssignment } from '../services/assignments';

/** Six weeks, as for the schedule. */
const MAX_DAYS = 42;

const clearBody = z
  .object({
    from: calendarDate,
    to: calendarDate,
    locationId: id.optional(),
    locationIds: z.array(id).min(1).max(500).optional(),
    employeeIds: z.array(id).min(1).max(500).optional(),
  })
  .refine(({ from, to }) => to >= from, { message: 'must not be before "from"', path: ['to'], abort: true })
  .refine(({ from, to }) => to <= addDays(from, MAX_DAYS - 1), {
    message: `the range can be at most ${MAX_DAYS} days`,
    path: ['to'],
  });

/** `today` is given so that tests can fix the date. */
export function createAssignmentsRouter(today: () => string): Router {
  const router = Router();
  const managerOnly = [requireAuth, requireRole('manager')];

  /** Takes everyone in the scope off their shifts, from today on. */
  router.post(
    '/clear',
    managerOnly,
    asyncHandler(async (req, res) => {
      res.json({ clearedShifts: await clearAssignments(clearBody.parse(req.body), today()) });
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
