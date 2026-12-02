import cookieParser from 'cookie-parser';
import express, { Router, type Express } from 'express';
import { createAuthRouter } from './auth/routes';
import { AppError, errorHandler } from './lib/errors';
import { todayInHelsinki } from './lib/today';
import { absencesRouter } from './routes/absences';
import { assignmentsRouter } from './routes/assignments';
import { createAutofillRouter } from './routes/autofill';
import { catalogRouter } from './routes/catalog';
import { createScheduleRouter } from './routes/schedule';
import { shiftsRouter } from './routes/shifts';
import { createSwapsRouter } from './routes/swaps';
import { createPlannerRouter } from './routes/planner';

export function createApp({ today = () => todayInHelsinki() }: { today?: () => string } = {}): Express {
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
  api.use('/assignments', assignmentsRouter);
  api.use('/absences', absencesRouter);
  api.use('/autofill', createAutofillRouter(today));
  api.use('/swaps', createSwapsRouter(today));
  api.use('/planner', createPlannerRouter(today));
  api.use(catalogRouter);
  app.use('/api', api);

  app.use(() => {
    throw new AppError(404, 'NOT_FOUND', 'Not found');
  });
  app.use(errorHandler);
  return app;
}
