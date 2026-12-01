import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/middleware';
import { asyncHandler } from '../lib/asyncHandler';
import { idParams } from '../lib/validation';
import { removeAssignment } from '../services/assignments';

export const assignmentsRouter = Router();

assignmentsRouter.delete(
  '/:id',
  requireAuth,
  requireRole('manager'),
  asyncHandler(async (req, res) => {
    await removeAssignment(idParams.parse(req.params).id);
    res.sendStatus(204);
  }),
);
