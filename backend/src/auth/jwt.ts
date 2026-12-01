import jwt from 'jsonwebtoken';
import { config } from '../config';

export const SESSION_LIFETIME_SECONDS = 7 * 24 * 60 * 60;

export function signToken(userId: number): string {
  return jwt.sign({}, config.jwtSecret, {
    algorithm: 'HS256',
    subject: String(userId),
    expiresIn: SESSION_LIFETIME_SECONDS,
  });
}

/** Null for any token that is expired, tampered with or not issued by this app. */
export function verifyToken(token: string): { userId: number } | null {
  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
    if (typeof payload === 'string') return null;
    const userId = Number(payload.sub);
    return Number.isInteger(userId) ? { userId } : null;
  } catch {
    return null;
  }
}
