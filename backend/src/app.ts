import cookieParser from 'cookie-parser';
import express, { Router, type Express } from 'express';
import { authRouter } from './auth/routes';
import { AppError, errorHandler } from './lib/errors';

export function createApp(): Express {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());

  const api = Router();
  api.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  api.use('/auth', authRouter);
  app.use('/api', api);

  app.use(() => {
    throw new AppError(404, 'NOT_FOUND', 'Not found');
  });
  app.use(errorHandler);
  return app;
}
