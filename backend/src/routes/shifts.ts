import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/middleware';
import { asyncHandler } from '../lib/asyncHandler';
import { id, idParams } from '../lib/validation';
import { assignEmployee } from '../services/assignments';
import { getSuggestions } from '../services/availability';

const assignmentBody = z.object({ employeeId: id });

export const shiftsRouter = Router();
const managerOnly = [requireAuth, requireRole('manager')];

shiftsRouter.get(
  '/:id/suggestions',
  managerOnly,
  asyncHandler(async (req, res) => {
    res.json(await getSuggestions(idParams.parse(req.params).id));
  }),
);

shiftsRouter.post(
  '/:id/assignments',
  managerOnly,
  asyncHandler(async (req, res) => {
    const { employeeId } = assignmentBody.parse(req.body);
    res.status(201).json(await assignEmployee(idParams.parse(req.params).id, employeeId));
  }),
);
