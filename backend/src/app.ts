import cookieParser from 'cookie-parser';
import { join } from 'node:path';
import express, { Router, type Express } from 'express';
import { createAuthRouter } from './auth/routes';
import { AppError, errorHandler } from './lib/errors';
import { timeInHelsinki, todayInHelsinki } from './lib/today';
import { absencesRouter } from './routes/absences';
import { createAssignmentsRouter } from './routes/assignments';
import { createAutofillRouter } from './routes/autofill';
import { catalogRouter } from './routes/catalog';
import { createScheduleRouter } from './routes/schedule';
import { shiftsRouter } from './routes/shifts';
import { createSwapsRouter } from './routes/swaps';
import { createPlannerRouter } from './routes/planner';
import { rowOrdersRouter } from './routes/rowOrders';

export function createApp({
  today = () => todayInHelsinki(),
  time = () => timeInHelsinki(),
}: { today?: () => string; time?: () => string } = {}): Express {
  const app = express();
  // Behind nginx, every request comes from the proxy; this reads the visitor's address that the
  // proxy passes on, which the login limit needs. Without a proxy, such a header could be forged.
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
  app.use(express.json());
  app.use(cookieParser());

  const api = Router();
  api.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  api.use('/auth', createAuthRouter());
  api.use('/schedule', createScheduleRouter(today));
  api.use('/shifts', shiftsRouter);
  api.use('/assignments', createAssignmentsRouter(today, time));
  api.use('/absences', absencesRouter);
  api.use('/autofill', createAutofillRouter(today));
  api.use('/swaps', createSwapsRouter(today));
  api.use('/planner', createPlannerRouter(today));
  api.use('/row-orders', rowOrdersRouter);
  api.use(catalogRouter);
  app.use('/api', api);

  // In production one server is the whole app: it also serves the built frontend, and the
  // frontend's own page for any other address, which the app's router then handles.
  const staticDir = process.env.STATIC_DIR;
  if (staticDir) {
    app.use(express.static(staticDir, { index: false }));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(join(staticDir, 'index.html'));
    });
  }

  app.use(() => {
    throw new AppError(404, 'NOT_FOUND', 'Not found');
  });
  app.use(errorHandler);
  return app;
}
