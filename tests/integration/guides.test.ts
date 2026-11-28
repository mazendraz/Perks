import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { readConfig } from '../../apps/api/src/config.js';
import { buildApp } from '../../apps/api/src/server.js';
import { seed } from '../../db/seed.js';
import { login } from '../helpers.js';
const c = readConfig(),
  db = new pg.Client({ connectionString: c.DATABASE_MIGRATOR_URL }),
  { app } = await buildApp({ APP_ENV: 'test', LOG_LEVEL: 'silent' });
let owner: Awaited<ReturnType<typeof login>>, cashier: typeof owner;
before(async () => {
  await db.connect();
  await seed(db);
  await app.ready();
  owner = await login(app, 'owner@bunn.test');
  cashier = await login(app, 'cashier@bunn.test');
});
after(async () => {
  await app.close();
  await db.end();
});

test('each person keeps their own mascot guide progress', async () => {
  const empty = await app.inject({ url: '/api/v1/me/guides', headers: cashier });
  assert.equal(empty.statusCode, 200, empty.body);
  assert.deepEqual(empty.json(), { progress: {} });

  const save = (headers: typeof owner, id: string, state: string) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/me/guides/' + encodeURIComponent(id),
      headers,
      payload: { state },
    });
  assert.equal((await save(cashier, 'tour:cashier', 'skipped')).statusCode, 200);
  // Watching it later replaces "skipped".
  assert.equal((await save(cashier, 'tour:cashier', 'done')).statusCode, 200);
  assert.equal((await save(cashier, 'hint:programs', 'done')).statusCode, 200);

  const mine = await app.inject({ url: '/api/v1/me/guides', headers: cashier });
  assert.deepEqual(mine.json().progress, { 'tour:cashier': 'done', 'hint:programs': 'done' });
  // Another account sees none of it.
  const theirs = await app.inject({ url: '/api/v1/me/guides', headers: owner });
  assert.deepEqual(theirs.json().progress, {});

  assert.equal((await save(cashier, 'Tour Cashier', 'done')).statusCode, 422);
  assert.equal((await save(cashier, 'tour:cashier', 'maybe')).statusCode, 422);
  // Signed out: nothing to read.
  assert.equal((await app.inject({ url: '/api/v1/me/guides' })).statusCode, 401);
});
