import { and, eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import type { RowOrdersDto } from '@shared/dto';
import { requireAuth } from '../auth/middleware';
import { db } from '../db/client';
import { rowOrders } from '../db/schema';
import { asyncHandler } from '../lib/asyncHandler';
import { id } from '../lib/validation';

const viewParams = z.object({ view: z.enum(['location', 'employee']) });
/** Room for far more locations or people than a cleaning firm has. */
const orderBody = z.object({ ids: z.array(id).min(1).max(1000) });

/** The order each user dragged the calendar's rows into, so it follows them to any browser. */
export const rowOrdersRouter = Router();

rowOrdersRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const rows = await db.select().from(rowOrders).where(eq(rowOrders.userId, req.user!.id));
    const find = (view: string) => rows.find((r) => r.view === view)?.ids ?? null;
    const body: RowOrdersDto = { location: find('location'), employee: find('employee') };
    res.json(body);
  }),
);

rowOrdersRouter.put(
  '/:view',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { view } = viewParams.parse(req.params);
    const { ids } = orderBody.parse(req.body);
    await db
      .insert(rowOrders)
      .values({ userId: req.user!.id, view, ids })
      .onConflictDoUpdate({ target: [rowOrders.userId, rowOrders.view], set: { ids } });
    res.sendStatus(204);
  }),
);

/** Back to the default order. */
rowOrdersRouter.delete(
  '/:view',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { view } = viewParams.parse(req.params);
    await db.delete(rowOrders).where(and(eq(rowOrders.userId, req.user!.id), eq(rowOrders.view, view)));
    res.sendStatus(204);
  }),
);
