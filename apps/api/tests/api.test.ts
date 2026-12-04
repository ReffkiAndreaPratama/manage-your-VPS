import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fleetpanel-test-'));
process.env.FLEETPANEL_DATA_DIR = tmp;
process.env.FLEETPANEL_DB_PATH = path.join(tmp, 'test.db');
process.env.FLEETPANEL_METRICS_INTERVAL_MS = '0';

// Import after env is set.
const { getDb, closeDb } = require('../src/db') as typeof import('../src/db');
const { buildServer } = require('../src/server') as typeof import('../src/server');

let app: Awaited<ReturnType<typeof buildServer>>;

before(async () => {
  getDb();
  app = await buildServer();
  await app.ready();
});

after(async () => {
  await app.close();
  closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('health endpoint', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/health' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().ok, true);
});

test('first-run registration creates admin', async () => {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email: 'admin@example.com', name: 'Admin', password: 'supersecret' },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.user.role, 'admin');
  assert.ok(body.token);
});

test('unauthenticated requests are rejected', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/servers' });
  assert.equal(res.statusCode, 401);
});

test('login + me + create server + list', async () => {
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: 'admin@example.com', password: 'supersecret' },
  });
  assert.equal(login.statusCode, 200);
  const token = login.json().token;
  const auth = { authorization: `Bearer ${token}` };

  const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth });
  assert.equal(me.statusCode, 200);
  assert.equal(me.json().user.email, 'admin@example.com');

  const create = await app.inject({
    method: 'POST',
    url: '/api/servers',
    headers: auth,
    payload: { name: 'web-1', host: '10.0.0.1', username: 'deploy', authType: 'key', secret: 'fake-key', tags: ['web'], group: 'prod' },
  });
  assert.equal(create.statusCode, 200);
  const server = create.json().server;
  assert.equal(server.name, 'web-1');
  assert.equal(server.host, '10.0.0.1');
  assert.equal(server.status, 'unknown');
  // secret must never be returned
  assert.equal(JSON.stringify(server).includes('fake-key'), false);

  const list = await app.inject({ method: 'GET', url: '/api/servers', headers: auth });
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().servers.length, 1);
});

test('viewer cannot create server', async () => {
  const db = getDb();
  // create a viewer user via admin token
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@example.com', password: 'supersecret' } });
  const adminToken = login.json().token;
  await app.inject({
    method: 'POST', url: '/api/users', headers: { authorization: `Bearer ${adminToken}` },
    payload: { email: 'viewer@example.com', password: 'supersecret', role: 'viewer' },
  });
  const vlogin = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'viewer@example.com', password: 'supersecret' } });
  const vToken = vlogin.json().token;
  const res = await app.inject({
    method: 'POST', url: '/api/servers', headers: { authorization: `Bearer ${vToken}` },
    payload: { name: 'x', host: '1.1.1.1', username: 'u' },
  });
  assert.equal(res.statusCode, 403);
  void db;
});
