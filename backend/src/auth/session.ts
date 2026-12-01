import type { CookieOptions } from 'express';

export const SESSION_COOKIE = 'session';

export function sessionCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    // The demo runs on plain http://localhost, where a Secure cookie would not be sent back.
    secure: process.env.NODE_ENV === 'production',
  };
}
