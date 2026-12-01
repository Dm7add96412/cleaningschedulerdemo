import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware';
import { asyncHandler } from '../lib/asyncHandler';
import { addDays } from '../lib/dates';
import { calendarDate } from '../lib/validation';
import { getSchedule } from '../services/shifts';

/** Six weeks, which covers any month grid. */
const MAX_DAYS = 42;

const scheduleQuery = z
  .object({ from: calendarDate, to: calendarDate })
  .refine(({ from, to }) => to >= from, { message: 'must not be before "from"', path: ['to'], abort: true })
  .refine(({ from, to }) => to <= addDays(from, MAX_DAYS - 1), {
    message: `the range can be at most ${MAX_DAYS} days`,
    path: ['to'],
  });

export const scheduleRouter = Router();

scheduleRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { from, to } = scheduleQuery.parse(req.query);
    res.json(await getSchedule(from, to, req.user!));
  }),
);
