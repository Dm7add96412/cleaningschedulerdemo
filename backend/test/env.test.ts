import { describe, expect, it } from 'vitest';
import { databaseUrl, requireEnv } from '../src/env';

describe('requireEnv', () => {
  it('returns a value that is set', () => {
    expect(requireEnv({ JWT_SECRET: 'abc' }, 'JWT_SECRET')).toBe('abc');
  });

  it.each([
    ['missing', {}],
    ['empty', { JWT_SECRET: '' }],
    ['only spaces', { JWT_SECRET: '   ' }],
  ])('refuses a value that is %s, and says where to set it', (_label, env) => {
    expect(() => requireEnv(env, 'JWT_SECRET')).toThrow(/JWT_SECRET is not set.*\.env\.example/);
  });
});

describe('databaseUrl', () => {
  it('uses DATABASE_URL as it is when given', () => {
    expect(databaseUrl({ DATABASE_URL: 'postgres://u:p@db:5432/x' }, 'scheduler')).toBe('postgres://u:p@db:5432/x');
  });

  it('otherwise builds a local address from POSTGRES_PASSWORD', () => {
    expect(databaseUrl({ POSTGRES_PASSWORD: 'abc123' }, 'scheduler_test')).toBe(
      'postgres://scheduler:abc123@127.0.0.1:5432/scheduler_test',
    );
  });

  it('connects to another host when DATABASE_HOST says so, as inside Docker', () => {
    expect(new URL(databaseUrl({ POSTGRES_PASSWORD: 'abc', DATABASE_HOST: 'db' }, 'scheduler')).hostname).toBe('db');
  });

  it('copes with a password containing characters that are special in addresses', () => {
    const url = new URL(databaseUrl({ POSTGRES_PASSWORD: 'p@ss:/#?%' }, 'scheduler'));
    expect(url.hostname).toBe('127.0.0.1');
    expect(decodeURIComponent(url.password)).toBe('p@ss:/#?%');
  });

  it('refuses to guess a password', () => {
    expect(() => databaseUrl({}, 'scheduler')).toThrow(/POSTGRES_PASSWORD is not set/);
  });
});
