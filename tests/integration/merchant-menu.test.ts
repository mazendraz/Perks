import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { buildApp } from '../../apps/api/src/server.js';
import { readConfig } from '../../apps/api/src/config.js';
import { ids, seed } from '../../db/seed.js';
import { decodeQr } from '../../tools/qr-codec.js';
import { adminLogin, login } from '../helpers.js';

const config = readConfig();
const db = new pg.Client({ connectionString: config.DATABASE_MIGRATOR_URL });
const { app } = await buildApp({ APP_ENV: 'test', LOG_LEVEL: 'silent' });
const path = '/api/v1/merchants/' + ids.merchantA + '/menu';
const empty = { ar: '', en: '' };
const drinks = randomUUID();
const latte = randomUUID();
const croissant = randomUUID();
const menu = {
  title: { ar: 'منيو بن وحكاية', en: 'Bunn menu' },
  description: empty,
  layout: 'list',
  hero: 'compact',
  font: 'modern',
  categories: [
    {
      id: drinks,
      name: { ar: 'مشروبات', en: 'Drinks' },
      items: [
        // Arabic only: the public page falls back to the language that was written.
        {
          id: latte,
          name: { ar: 'لاتيه', en: '' },
          description: empty,
          price: 4950,
          available: true,
        },
        {
          id: croissant,
          name: { ar: '', en: 'Croissant' },
          description: empty,
          price: 3000,
          available: false,
        },
      ],
    },
  ],
};
type Headers = Record<string, string>;
let owner: Headers, other: Headers, cashier: Headers, admin: Headers;

before(async () => {
  await db.connect();
  await seed(db);
  await app.ready();
  owner = await login(app, 'owner@bunn.test');
  other = await login(app, 'owner@lamsa.test');
  cashier = await login(app, 'cashier@bunn.test');
  admin = await adminLogin(app, db);
});
after(async () => {
  await app.close();
  await db.end();
});

const write = (action: string, revision: number, headers: Headers, value: unknown = menu) =>
  app.inject({
    method: 'PUT',
    url: path,
    headers: { ...headers, 'if-match': String(revision) },
    payload: action === 'unpublish' ? { action } : { action, menu: value },
  });
const [category] = menu.categories;
const [first, second] = category!.items;
const withPrice = (price: number) => ({
  ...menu,
  categories: [{ ...category, items: [{ ...first, price }, second] }],
});
const counts = async () =>
  (
    await db.query<{ transactions: string; ledger: string; requests: string; memberships: string }>(
      'SELECT (SELECT count(*) FROM loyalty_transactions) AS transactions, (SELECT count(*) FROM ledger_entries) AS ledger, (SELECT count(*) FROM stamp_requests) AS requests, (SELECT count(*) FROM memberships) AS memberships',
    )
  ).rows[0];

test('owner drafts, publishes, revises and unpublishes; customers only see the published copy', async () => {
  assert.equal((await app.inject({ url: path })).statusCode, 401);
  const fresh = await app.inject({ url: path, headers: owner });
  assert.equal(fresh.statusCode, 200, fresh.body);
  assert.deepEqual(fresh.json(), {
    menu: null,
    revision: 1,
    publicUrl: null,
    published: false,
    hasUnpublishedChanges: false,
  });

  const draft = await write('save', 1, owner);
  assert.equal(draft.statusCode, 200, draft.body);
  assert.equal(draft.json().published, false);
  // A "refresh" reads the same draft back, prices in piasters.
  const reread = (await app.inject({ url: path, headers: owner })).json();
  assert.equal(reread.menu.categories[0].items[0].price, 4950);
  assert.equal(reread.revision, draft.json().revision);
  const url = new URL(draft.json().publicUrl);
  const code = url.pathname.split('/').pop()!;
  const publicPath = '/api/v1/public/menus/' + code;
  assert.equal((await app.inject({ url: publicPath })).statusCode, 404, 'drafts are private');
  assert.equal((await write('publish', 1, owner)).statusCode, 409, 'stale revision');

  const published = await write('publish', draft.json().revision, owner);
  assert.equal(published.statusCode, 200, published.body);
  assert.equal(published.json().hasUnpublishedChanges, false);
  const before = await counts();
  const shown = await app.inject({ url: publicPath });
  assert.equal(shown.statusCode, 200, shown.body);
  assert.equal(shown.headers['cache-control'], 'no-store');
  assert.equal(shown.json().merchant.name, 'بن وحكاية');
  assert.equal(shown.json().menu.categories[0].items[0].price, 4950);
  assert.equal(shown.json().menu.categories[0].items[1].available, false);
  const qr = await app.inject({ url: publicPath + '/qr' });
  assert.equal(qr.statusCode, 200);
  assert.equal(qr.headers['content-type'], 'image/png');
  assert.equal(await decodeQr(qr.rawPayload), url.href);
  assert.deepEqual(await counts(), before, 'viewing a menu creates no stamp, card or order');

  // Change a price in the draft: customers still see the old one until it is published.
  const revised = await write('save', published.json().revision, owner, withPrice(5500));
  assert.equal(revised.statusCode, 200, revised.body);
  assert.equal(revised.json().hasUnpublishedChanges, true);
  assert.equal(
    (await app.inject({ url: publicPath })).json().menu.categories[0].items[0].price,
    4950,
  );
  const republished = await write('publish', revised.json().revision, owner, withPrice(5500));
  assert.equal(republished.statusCode, 200, republished.body);
  assert.equal(republished.json().publicUrl, url.href, 'same link and QR after publishing');
  assert.equal(
    (await app.inject({ url: publicPath })).json().menu.categories[0].items[0].price,
    5500,
  );

  const off = await write('unpublish', republished.json().revision, owner);
  assert.equal(off.statusCode, 200, off.body);
  assert.equal(off.json().published, false);
  assert.equal(off.json().menu.categories[0].items[0].price, 5500, 'draft kept after unpublish');
  assert.equal((await app.inject({ url: publicPath })).statusCode, 404);
  assert.equal((await app.inject({ url: publicPath + '/qr' })).statusCode, 404);
  const again = await write('publish', off.json().revision, owner, off.json().menu);
  assert.equal(again.statusCode, 200, again.body);
  assert.equal(again.json().publicUrl, url.href);
  assert.equal((await app.inject({ url: publicPath })).statusCode, 200);

  // Malformed and unknown links.
  assert.equal((await app.inject({ url: '/api/v1/public/menus/not-a-code' })).statusCode, 422);
  assert.equal(
    (await app.inject({ url: '/api/v1/public/menus/' + 'f'.repeat(32) })).statusCode,
    404,
  );
});

test('two tabs: the second stale save is rejected and the first save is kept', async () => {
  const current = (await app.inject({ url: path, headers: owner })).json();
  const tabOne = await write('save', current.revision, owner, withPrice(6000));
  assert.equal(tabOne.statusCode, 200, tabOne.body);
  const tabTwo = await write('save', current.revision, owner, withPrice(7000));
  assert.equal(tabTwo.statusCode, 409);
  assert.equal(tabTwo.json().error.code, 'REVISION_CONFLICT');
  const kept = (await app.inject({ url: path, headers: owner })).json();
  assert.equal(kept.menu.categories[0].items[0].price, 6000);
});

test('cashiers, other shops and the admin owner preview cannot change the menu', async () => {
  const current = (await app.inject({ url: path, headers: owner })).json();
  const code = new URL(current.publicUrl).pathname.split('/').pop()!;

  // Cashier of the same shop: no read of the draft, no write.
  assert.equal((await app.inject({ url: path, headers: cashier })).statusCode, 403);
  assert.equal((await write('save', current.revision, cashier, withPrice(1))).statusCode, 403);
  assert.equal((await write('unpublish', current.revision, cashier)).statusCode, 403);

  // Owner of another shop: cannot read or write shop A's draft...
  assert.equal((await app.inject({ url: path, headers: other })).statusCode, 404);
  assert.equal((await write('save', current.revision, other, withPrice(1))).statusCode, 404);
  assert.equal((await write('publish', 1, other)).statusCode, 404);
  // ...but can read the published menu at its public link, like anyone.
  assert.equal(
    (await app.inject({ url: '/api/v1/public/menus/' + code, headers: other })).statusCode,
    200,
  );

  // Admin owner preview: reads, never writes.
  const opened = await app.inject({
    url: '/api/v1/platform/merchants/' + ids.merchantA + '/owner-preview',
    headers: admin,
  });
  assert.equal(opened.statusCode, 200, opened.body);
  const preview = {
    ...admin,
    'x-nuqta-owner-preview': ids.merchantA + ':' + opened.json().grant.id,
  };
  const read = await app.inject({ url: path, headers: preview });
  assert.equal(read.statusCode, 200, read.body);
  assert.equal(read.json().revision, current.revision);
  const attempt = await write('save', current.revision, preview, withPrice(1));
  assert.equal(attempt.statusCode, 403, attempt.body);
  assert.equal(attempt.json().error.code, 'OWNER_PREVIEW_READ_ONLY');

  const after = (await app.inject({ url: path, headers: owner })).json();
  assert.equal(after.revision, current.revision);
  assert.deepEqual(after.menu, current.menu);
});

test('rejects invalid menus and publishing an empty one', async () => {
  const current = (await app.inject({ url: path, headers: owner })).json();
  const nameless = { ...menu, title: empty };
  assert.equal((await write('save', current.revision, owner, nameless)).statusCode, 422);
  assert.equal((await write('save', current.revision, owner, withPrice(49.5))).statusCode, 422);
  assert.equal((await write('save', current.revision, owner, withPrice(-1))).statusCode, 422);
  const noItems = { ...menu, categories: [{ ...menu.categories[0], items: [] }] };
  assert.equal((await write('publish', current.revision, owner, noItems)).statusCode, 422);
});
