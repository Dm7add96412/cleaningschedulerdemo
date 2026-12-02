import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import type { ApiErrorBody, AutofillConflictDto } from '@shared/dto';

/** An expected failure that is safe to describe to the client. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** Structured detail the client can act on, such as which rows of a request failed. */
    readonly details?: AutofillConflictDto[],
  ) {
    super(message);
  }
}

function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) {
    const message = err.issues
      .map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
      .join('; ');
    return new AppError(400, 'VALIDATION_ERROR', message);
  }
  // express.json() raises this when the request body is not valid JSON.
  if (err instanceof SyntaxError && 'body' in err) {
    return new AppError(400, 'VALIDATION_ERROR', 'Request body is not valid JSON');
  }
  console.error(err);
  return new AppError(500, 'INTERNAL', 'Something went wrong');
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const { status, code, message, details } = toAppError(err);
  const body: ApiErrorBody = { error: details === undefined ? { code, message } : { code, message, details } };
  res.status(status).json(body);
};
