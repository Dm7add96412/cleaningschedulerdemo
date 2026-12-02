import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/middleware';
import { asyncHandler } from '../lib/asyncHandler';
import { calendarDate, id, idParams } from '../lib/validation';
import { createAbsence, deleteAbsence, previewAbsence, updateAbsence } from '../services/absences';

const dateRange = { startDate: calendarDate, endDate: calendarDate };

const endNotBeforeStart = (range: { startDate: string; endDate: string }) => range.endDate >= range.startDate;
const endError = { message: 'must not be before "startDate"', path: ['endDate'] };

const previewQuery = z
  .object({ employeeId: z.coerce.number().pipe(id), ...dateRange })
  .refine(endNotBeforeStart, endError);

const absenceBody = z
  .object({
    employeeId: id,
    type: z.enum(['sick', 'holiday']),
    ...dateRange,
    note: z.string().trim().max(500).optional(),
  })
  .refine(endNotBeforeStart, endError);

const datesBody = z.object(dateRange).refine(endNotBeforeStart, endError);

export const absencesRouter = Router();
const managerOnly = [requireAuth, requireRole('manager')];

absencesRouter.get(
  '/preview',
  managerOnly,
  asyncHandler(async (req, res) => {
    const { employeeId, startDate, endDate } = previewQuery.parse(req.query);
    res.json(await previewAbsence(employeeId, startDate, endDate));
  }),
);

absencesRouter.post(
  '/',
  managerOnly,
  asyncHandler(async (req, res) => {
    res.status(201).json(await createAbsence(absenceBody.parse(req.body)));
  }),
);

absencesRouter.patch(
  '/:id',
  managerOnly,
  asyncHandler(async (req, res) => {
    const { startDate, endDate } = datesBody.parse(req.body);
    res.json(await updateAbsence(idParams.parse(req.params).id, startDate, endDate));
  }),
);

absencesRouter.delete(
  '/:id',
  managerOnly,
  asyncHandler(async (req, res) => {
    await deleteAbsence(idParams.parse(req.params).id);
    res.sendStatus(204);
  }),
);
