import { eq } from 'drizzle-orm';
import type { RequestHandler } from 'express';
import type { Role, UserDto } from '@shared/dto';
import { db } from '../db/client';
import { users } from '../db/schema';
import { asyncHandler } from '../lib/asyncHandler';
import { AppError } from '../lib/errors';
import { verifyToken } from './jwt';
import { SESSION_COOKIE } from './session';
import { toUserDto } from './users';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Set by requireAuth. */
      user?: UserDto;
    }
  }
}

/** The user is read from the database each time, so a deleted account loses access at once. */
export const requireAuth: RequestHandler = asyncHandler(async (req, _res, next) => {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  const session = typeof token === 'string' ? verifyToken(token) : null;
  const [row] = session ? await db.select().from(users).where(eq(users.id, session.userId)) : [];
  if (!row) throw new AppError(401, 'UNAUTHENTICATED', 'Please log in');
  req.user = toUserDto(row);
  next();
});

/** Use after requireAuth. */
export function requireRole(role: Role): RequestHandler {
  return (req, _res, next) => {
    if (req.user?.role !== role) throw new AppError(403, 'FORBIDDEN', 'You do not have access to this');
    next();
  };
}
