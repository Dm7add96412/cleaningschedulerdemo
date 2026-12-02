import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool } from '../src/db/client';

afterAll(() => pool.end());
afterEach(() => {
  delete process.env.STATIC_DIR;
});

/** A built frontend: its page and one asset. */
function builtSite(): string {
  const dir = mkdtempSync(join(tmpdir(), 'site-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Cleaning Scheduler</title>');
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1)');
  return dir;
}

describe('serving the built frontend (STATIC_DIR)', () => {
  it('serves its files, and its page for any address the app routes itself', async () => {
    process.env.STATIC_DIR = builtSite();
    const app = createApp();

    const asset = await request(app).get('/assets/app.js');
    expect(asset.status).toBe(200);
    expect(asset.text).toBe('console.log(1)');

    for (const path of ['/', '/planner', '/login']) {
      const page = await request(app).get(path);
      expect(page.status).toBe(200);
      expect(page.text).toContain('Cleaning Scheduler');
    }
  });

  it('still answers unknown API addresses with a JSON 404', async () => {
    process.env.STATIC_DIR = builtSite();
    const res = await request(createApp()).get('/api/nothing-here');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('serves no pages without it', async () => {
    expect((await request(createApp()).get('/planner')).status).toBe(404);
  });
});
