/**
 * Slows down password guessing. Only failed logins count, and each attempt is counted as it
 * arrives, so sending many at once gains nothing. The counts are kept in memory: restarting the
 * API clears them, and several API instances would each count on their own.
 */
import type { Request, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit, type RateLimitRequestHandler } from 'express-rate-limit';
import { AppError } from '../lib/errors';

const WINDOW_MS = 15 * 60 * 1000;
/** Failures for one email from one address. */
const PER_ACCOUNT = 5;
/** Failures from one address across all emails. */
const PER_ADDRESS = 20;

/** IPv6 users get a whole block of addresses, so the library groups them by block. */
const address = (req: Request) => ipKeyGenerator(req.ip ?? '');

function limit(max: number, keyOf: (req: Request) => string): RateLimitRequestHandler {
  return rateLimit({
    windowMs: WINDOW_MS,
    limit: max,
    keyGenerator: keyOf,
    // Only a wrong email or password (401) counts. Everything else is taken back off the count,
    // including attempts that the other limit blocked.
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Both limiters run on the same requests; separate names keep their headers apart.
    identifier: `login-${max}`,
    handler: (req, _res, next) => {
      const resetTime = (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
      const minutes = Math.max(1, Math.ceil(((resetTime?.getTime() ?? Date.now() + WINDOW_MS) - Date.now()) / 60_000));
      next(
        new AppError(
          429,
          'TOO_MANY_ATTEMPTS',
          `Too many failed login attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
        ),
      );
    },
  });
}

/** Written the way the login reads it, so a change of case or spacing is not a fresh start. */
const attemptedEmail = (req: Request) => {
  const email: unknown = req.body?.email;
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
};

/**
 * The pairing of email and address is deliberate: a limit on the email alone would let anyone
 * lock the manager out by failing to log in as them.
 */
export function createLoginLimits(): RequestHandler[] {
  return [
    limit(PER_ADDRESS, address),
    limit(PER_ACCOUNT, (req) => `${address(req)} ${attemptedEmail(req)}`),
  ];
}
