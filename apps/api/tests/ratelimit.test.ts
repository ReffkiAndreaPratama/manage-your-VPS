import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fleetpanel-rl-'));
process.env.FLEETPANEL_DATA_DIR = tmp;
process.env.FLEETPANEL_DB_PATH = path.join(tmp, 'test.db');
process.env.FLEETPANEL_METRICS_INTERVAL_MS = '0';

const { getDb, closeDb } = require('../src/db') as typeof import('../src/db');
const { buildServer } = require('../src/server') as typeof import('../src/server');
const { resetRateLimits } = require('../src/rateLimit') as typeof import('../src/rateLimit');

let app: Awaited<ReturnType<typeof buildServer>>;
const email = 'rl@example.com';

before(async () => {
  resetRateLimits();
  getDb();
  app = await buildServer();
  await app.ready();
  await app.inject({ method: 'POST', url: '/api/auth/register', payload: { email, password: 'supersecret' } });
  resetRateLimits(); // clear register bucket
});

after(async () => { await app.close(); closeDb(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('login rate limit returns 429 after 5 attempts', async () => {
  resetRateLimits();
  let saw429 = false;
  let lastStatus = 0;
  for (let i = 0; i < 7; i++) {
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'wrong-password' } });
    lastStatus = res.statusCode;
    if (res.statusCode === 429) { saw429 = true; break; }
    assert.equal(res.statusCode, 401); // invalid password until rate-limited
  }
  assert.equal(saw429, true, `expected a 429; last=${lastStatus}`);

  // rate-limited request includes Retry-After + rate limit headers
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'wrong-password' } });
  assert.equal(res.statusCode, 429);
  assert.ok(res.headers['retry-after']);
  assert.equal(res.headers['x-ratelimit-limit'], '5');
});
