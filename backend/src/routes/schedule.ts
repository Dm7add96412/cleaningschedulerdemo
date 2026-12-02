import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth/middleware";
import { asyncHandler } from "../lib/asyncHandler";
import { addDays } from "../lib/dates";
import { calendarDate } from "../lib/validation";
import { getSchedule, openDays } from "../services/shifts";

/** Six weeks, which covers any month grid. */
const MAX_DAYS = 42;

const scheduleQuery = z
  .object({ from: calendarDate, to: calendarDate })
  .refine(({ from, to }) => to >= from, {
    message: 'must not be before "from"',
    path: ["to"],
    abort: true,
  })
  .refine(({ from, to }) => to <= addDays(from, MAX_DAYS - 1), {
    message: `the range can be at most ${MAX_DAYS} days`,
    path: ["to"],
  });

/** A year, which covers the date picker's months. */
const MAX_OPEN_DAYS = 366;

const openDaysQuery = z
  .object({ from: calendarDate, to: calendarDate })
  .refine(({ from, to }) => to >= from, {
    message: 'must not be before "from"',
    path: ["to"],
    abort: true,
  })
  .refine(({ from, to }) => to <= addDays(from, MAX_OPEN_DAYS - 1), {
    message: `the range can be at most ${MAX_OPEN_DAYS} days`,
    path: ["to"],
  });

/** `today` is given so that tests can fix the date. */
export function createScheduleRouter(today: () => string): Router {
  const scheduleRouter = Router();

  /** For the date picker: which days still need people. */
  scheduleRouter.get(
    "/open-days",
    requireAuth,
    asyncHandler(async (req, res) => {
      const { from, to } = openDaysQuery.parse(req.query);
      // Past days can no longer be staffed; none of their shifts are made or counted.
      const start = from < today() ? today() : from;
      res.json({ dates: start > to ? [] : await openDays(start, to) });
    }),
  );

  scheduleRouter.get(
    "/",
    requireAuth,
    asyncHandler(async (req, res) => {
      const { from, to } = scheduleQuery.parse(req.query);
      res.json(await getSchedule(from, to, req.user!));
    }),
  );

  return scheduleRouter;
}
