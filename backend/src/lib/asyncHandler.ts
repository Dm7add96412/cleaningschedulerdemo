import type { RequestHandler } from 'express';

/** Express 4 ignores rejected promises, so this forwards them to the error handler. */
export function asyncHandler(handler: (...args: Parameters<RequestHandler>) => Promise<void>): RequestHandler {
  return (req, res, next) => {
    handler(req, res, next).catch(next);
  };
}
