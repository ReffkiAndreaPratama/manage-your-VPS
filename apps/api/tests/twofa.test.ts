import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fleetpanel-2fa-'));
process.env.FLEETPANEL_DATA_DIR = tmp;
process.env.FLEETPANEL_DB_PATH = path.join(tmp, 'test.db');
process.env.FLEETPANEL_METRICS_INTERVAL_MS = '0';

const { getDb, closeDb } = require('../src/db') as typeof import('../src/db');
const { buildServer } = require('../src/server') as typeof import('../src/server');
const { totp } = require('../src/totp') as typeof import('../src/totp');

let app: Awaited<ReturnType<typeof buildServer>>;
let token = '';
const email = '2fa@example.com';
const password = 'supersecret';

before(async () => {
  getDb();
  app = await buildServer();
  await app.ready();
  const reg = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { email, password } });
  token = reg.json().token;
});

after(async () => { await app.close(); closeDb(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('2FA setup -> enable -> login requires TOTP, backup code works', async () => {
  const auth = { authorization: `Bearer ${token}` };

  const setup = await app.inject({ method: 'POST', url: '/api/auth/2fa/setup', headers: auth });
  assert.equal(setup.statusCode, 200);
  const secret = setup.json().secret as string;
  assert.ok(setup.json().otpauthUrl.startsWith('otpauth://totp/'));

  const enable = await app.inject({ method: 'POST', url: '/api/auth/2fa/enable', headers: auth, payload: { code: totp(secret, Date.now()) } });
  assert.equal(enable.statusCode, 200);
  const backupCodes = enable.json().backupCodes as string[];
  assert.equal(backupCodes.length, 8);

  // status enabled
  const status = await app.inject({ method: 'GET', url: '/api/auth/2fa/status', headers: auth });
  assert.equal(status.json().enabled, true);

  // login without TOTP -> 401 twoFactorRequired
  const no2fa = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });
  assert.equal(no2fa.statusCode, 401);
  assert.equal(no2fa.json().twoFactorRequired, true);

  // login with TOTP -> 200
  const withTotp = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password, totp: totp(secret, Date.now()) } });
  assert.equal(withTotp.statusCode, 200);

  // login with backup code -> 200; backup code is single-use
  const withBackup = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password, backupCode: backupCodes[0] } });
  assert.equal(withBackup.statusCode, 200);
  const reuse = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password, backupCode: backupCodes[0] } });
  assert.equal(reuse.statusCode, 401);
});
