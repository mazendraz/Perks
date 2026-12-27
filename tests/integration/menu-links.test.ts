import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { buildApp } from '../../apps/api/src/server.js';
import { readConfig } from '../../apps/api/src/config.js';
import { ids, seed } from '../../db/seed.js';
import { enrollmentTerms, key, login } from '../helpers.js';

const config = readConfig();
const db = new pg.Client({ connectionString: config.DATABASE_MIGRATOR_URL });
const { app } = await buildApp({ APP_ENV: 'test', LOG_LEVEL: 'silent' });
const base = '/api/v1/merchants/' + ids.merchantA + '/menu';
const empty = { ar: '', en: '' };
const menu = {
  title: { ar: 'منيو', en: 'Menu' },
  description: empty,
  layout: 'list',
  hero: 'compact',
  font: 'modern',
  categories: [
    {
      id: randomUUID(),
      name: { ar: 'مشروبات', en: 'Drinks' },
      items: [
        {
          id: randomUUID(),
          name: { ar: 'لاتيه', en: '' },
          description: empty,
          price: 4950,
          available: true,
        },
        {
          id: randomUUID(),
          name: { ar: 'موكا', en: '' },
          description: empty,
          price: 5500,
          available: true,
        },
      ],
    },
    { id: randomUUID(), name: { ar: 'فاضي', en: 'Empty' }, items: [] },
  ],
};
type Headers = Record<string, string>;
let owner: Headers, other: Headers, cashier: Headers, holder: Headers;

before(async () => {
  await db.connect();
  await seed(db);
  await db.query("UPDATE merchants SET services='both' WHERE id=$1", [ids.merchantA]);
  await db.query('DELETE FROM merchant_menus WHERE merchant_id=$1', [ids.merchantA]);
  await app.ready();
  owner = await login(app, 'owner@bunn.test');
  other = await login(app, 'owner@lamsa.test');
  cashier = await login(app, 'cashier@bunn.test');
  holder = await login(app, 'menu-holder-' + randomUUID() + '@nuqta.test');
  const joined = await app.inject({
    method: 'POST',
    url: '/api/v1/me/memberships',
    headers: { ...holder, ...key() },
    payload: {
      merchantId: ids.merchantA,
      programId: '40000000-0000-4000-8000-000000000001',
      programVersionId: '50000000-0000-4000-8000-000000000001',
      alias: 'Menu link holder',
      acceptedTerms: true,
      acceptedTermsHash: await enrollmentTerms(app, '40000000-0000-4000-8000-000000000001'),
      branchId: ids.branchA,
    },
  });
  assert.equal(joined.statusCode, 200);
});
after(async () => {
  await db.query("UPDATE merchants SET services='both' WHERE id=$1", [ids.merchantA]);
  await app.close();
  await db.end();
});

const summary = (headers: Headers) =>
  app.inject({ method: 'GET', url: base + '/summary', headers });
const cardMenu = async () =>
  (
    (await app.inject({ method: 'GET', url: '/api/v1/me/memberships', headers: holder })).json()
      .cards as { merchant_id: string; menu_code?: string | null }[]
  ).find((c) => c.merchant_id === ids.merchantA)?.menu_code;

test('the team sees the menu state; the link appears only once it is live', async () => {
  let r = await summary(cashier);
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.json(), {
    publicUrl: null,
    code: null,
    created: false,
    published: false,
    hasUnpublishedChanges: false,
    ordering: true,
    level: 'orders',
    categories: 0,
    items: 0,
  });
  assert.equal(await cardMenu(), null);

  const { revision } = (await app.inject({ method: 'GET', url: base, headers: owner })).json();
  const saved = await app.inject({
    method: 'PUT',
    url: base,
    headers: { ...owner, 'if-match': String(revision) },
    payload: { action: 'save', menu },
  });
  assert.equal(saved.statusCode, 200, saved.body);
  r = await summary(cashier);
  assert.equal(r.json().created, true);
  assert.equal(r.json().published, false);
  assert.equal(r.json().code, null, 'a draft menu has no link for the team');
  assert.equal(r.json().items, 2);
  assert.equal(r.json().categories, 1, 'an empty section is not counted');

  const published = await app.inject({
    method: 'PUT',
    url: base,
    headers: { ...owner, 'if-match': String(saved.json().revision) },
    payload: { action: 'publish', menu },
  });
  assert.equal(published.statusCode, 200, published.body);
  r = await summary(owner);
  assert.equal(r.json().published, true);
  assert.match(r.json().code, /^[a-f0-9]{32}$/);
  assert.equal(r.json().publicUrl, config.PUBLIC_APP_ORIGIN + '/menu/' + r.json().code);
  assert.equal(await cardMenu(), r.json().code, "the loyalty card leads to the shop's menu");
});

test('another shop, and a card-only shop, get no summary', async () => {
  assert.equal((await summary(other)).statusCode, 404);
  assert.equal((await summary(holder)).statusCode, 404);
  await db.query("UPDATE merchants SET services='loyalty' WHERE id=$1", [ids.merchantA]);
  assert.equal((await summary(owner)).statusCode, 404);
  assert.equal(await cardMenu(), null, 'a card-only shop shows no menu link on its cards');
  await db.query("UPDATE merchants SET services='both' WHERE id=$1", [ids.merchantA]);
});

test('the live menu counts visitors, item views and confirmed orders without knowing anyone', async () => {
  await db.query('DELETE FROM menu_events WHERE merchant_id=$1', [ids.merchantA]);
  const { code } = (await summary(owner)).json() as { code: string };
  const [drinks] = menu.categories;
  const [latte, mocha] = drinks!.items;
  const send = (body: unknown, headers: Headers = { origin: config.PUBLIC_APP_ORIGIN }) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/public/menus/' + code + '/events',
      headers,
      payload: body as Record<string, unknown>,
    });
  const one = randomUUID(),
    two = randomUUID();
  assert.equal((await send({ kind: 'open', visitor: one })).statusCode, 204);
  assert.equal((await send({ kind: 'open', visitor: one })).statusCode, 204, 'a reopen is quiet');
  assert.equal((await send({ kind: 'open', visitor: two })).statusCode, 204);
  await send({ kind: 'item', visitor: one, itemId: latte!.id });
  await send({ kind: 'item', visitor: one, itemId: latte!.id });
  await send({ kind: 'item', visitor: two, itemId: randomUUID() });
  const order = {
    kind: 'order',
    visitor: two,
    lines: [
      { id: latte!.id, count: 2 },
      { id: latte!.id, count: 1 },
      { id: mocha!.id, count: 1 },
      { id: randomUUID(), count: 5 },
    ],
  };
  assert.equal((await send(order)).statusCode, 204);
  await send(order);
  assert.equal((await send({ kind: 'open', visitor: one }, {})).statusCode, 403, 'other sites');
  assert.equal((await send({ kind: 'open', visitor: 'me' })).statusCode, 422);

  const r = await app.inject({ method: 'GET', url: base + '/stats?days=7', headers: owner });
  assert.equal(r.statusCode, 200, r.body);
  const stats = r.json();
  assert.deepEqual(stats.period, {
    visitors: 2,
    opens: 2,
    itemViews: 1,
    orders: 1,
    orderedItems: 4,
  });
  assert.deepEqual(stats.today, { visitors: 2, orders: 1 });
  assert.deepEqual(stats.previous, { visitors: 0, orders: 0 });
  assert.equal(stats.top[0].id, latte!.id);
  assert.equal(stats.top[0].ordered, 3);
  assert.equal(stats.top[0].views, 1);
  assert.equal(stats.top[1].id, mocha!.id);
  assert.equal(stats.top[0].name.ar, 'لاتيه');
  const stored = (
    await db.query<{ lines: unknown }>(
      "SELECT lines FROM menu_events WHERE merchant_id=$1 AND kind='order'",
      [ids.merchantA],
    )
  ).rows;
  assert.equal(stored.length, 1);
  assert.equal(JSON.stringify(stored[0]!.lines).includes('Menu link holder'), false);

  assert.equal(
    (await app.inject({ method: 'GET', url: base + '/stats', headers: cashier })).statusCode,
    403,
  );
  assert.equal(
    (await app.inject({ method: 'GET', url: base + '/stats', headers: other })).statusCode,
    404,
  );
  assert.equal(
    (await app.inject({ method: 'GET', url: base + '/stats?days=5', headers: owner })).statusCode,
    422,
  );
  // A card-only shop's old menu link counts nothing.
  await db.query("UPDATE merchants SET services='loyalty' WHERE id=$1", [ids.merchantA]);
  await send({ kind: 'open', visitor: randomUUID() });
  await db.query("UPDATE merchants SET services='both' WHERE id=$1", [ids.merchantA]);
  const after = (await app.inject({ method: 'GET', url: base + '/stats', headers: owner })).json();
  assert.equal(after.period.opens, 2);
});
