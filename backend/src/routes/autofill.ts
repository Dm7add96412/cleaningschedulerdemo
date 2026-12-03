import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/middleware';
import { asyncHandler } from '../lib/asyncHandler';
import { addDays } from '../lib/dates';
import { calendarDate, id } from '../lib/validation';
import { applyAutofill, previewAutofill } from '../services/autofill';

/** Six weeks, as for the schedule. */
const MAX_DAYS = 42;

const previewBody = z
  .object({
    from: calendarDate,
    to: calendarDate,
    locationId: id.optional(),
    locationIds: z.array(id).min(1).max(500).optional(),
  })
  .refine(({ from, to }) => to >= from, { message: 'must not be before "from"', path: ['to'], abort: true })
  .refine(({ from, to }) => to <= addDays(from, MAX_DAYS - 1), {
    message: `the range can be at most ${MAX_DAYS} days`,
    path: ['to'],
  });

/** A month of contracts is about 260 places; this leaves room for more. */
const MAX_ROWS = 500;

const applyBody = z.object({
  assignments: z.array(z.object({ shiftId: id, employeeId: id })).min(1).max(MAX_ROWS),
});

/** `today` is given so that tests can fix the date. */
export function createAutofillRouter(today: () => string): Router {
  const router = Router();
  const managerOnly = [requireAuth, requireRole('manager')];

  router.post(
    '/preview',
    managerOnly,
    asyncHandler(async (req, res) => {
      res.json(await previewAutofill(previewBody.parse(req.body), today()));
    }),
  );

  router.post(
    '/apply',
    managerOnly,
    asyncHandler(async (req, res) => {
      const { assignments } = applyBody.parse(req.body);
      res.status(201).json(await applyAutofill(assignments, today()));
    }),
  );

  return router;
}
