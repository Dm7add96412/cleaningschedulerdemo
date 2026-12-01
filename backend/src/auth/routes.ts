import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/client';
import { users } from '../db/schema';
import { asyncHandler } from '../lib/asyncHandler';
import { AppError } from '../lib/errors';
import { SESSION_LIFETIME_SECONDS, signToken } from './jwt';
import { requireAuth } from './middleware';
import { SESSION_COOKIE, sessionCookieOptions } from './session';
import { toUserDto } from './users';

const loginBody = z.object({
  email: z.string().trim().toLowerCase().min(1),
  password: z.string().min(1),
});

// Compared against when the email is unknown, so both failures take about as long.
const unknownUserHash = bcrypt.hashSync('no such user', 10);

export const authRouter = Router();

authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { email, password } = loginBody.parse(req.body);
    const [user] = await db.select().from(users).where(eq(users.email, email));
    const passwordMatches = await bcrypt.compare(password, user?.passwordHash ?? unknownUserHash);
    if (!user || !passwordMatches) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Wrong email or password');
    }
    res.cookie(SESSION_COOKIE, signToken(user.id), {
      ...sessionCookieOptions(),
      maxAge: SESSION_LIFETIME_SECONDS * 1000,
    });
    res.json(toUserDto(user));
  }),
);

authRouter.post('/logout', requireAuth, (_req, res) => {
  res.clearCookie(SESSION_COOKIE, sessionCookieOptions());
  res.sendStatus(204);
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json(req.user);
});
