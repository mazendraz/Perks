import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import pg from 'pg';
import sharp from 'sharp';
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
// The shop's running program, without its stamp rules.
const loyalty = { slug: 'bunn', reward: 'أي مشروب ساخن مجانًا' };
let owner: Headers, other: Headers, cashier: Headers, admin: Headers;

before(async () => {
  await db.connect();
  await seed(db);
  // Earlier test files in a full run leave a logo and a published menu behind; this file
  // starts from a shop that never made a menu, whatever ran before it.
  await db.query('UPDATE merchants SET logo_asset_id=NULL WHERE id=$1', [ids.merchantA]);
  await db.query('DELETE FROM merchant_menus WHERE merchant_id=$1', [ids.merchantA]);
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
  const { branches } = fresh.json();
  assert.deepEqual(fresh.json(), {
    menu: null,
    live: null,
    revision: 1,
    publicUrl: null,
    published: false,
    hasUnpublishedChanges: false,
    // The menu follows the shop identity the loyalty card already uses.
    brand: {
      name: 'بن وحكاية',
      logoAssetId: null,
      primary: '#6F3F22',
      accent: '#E2A85B',
      surface: '#FBF5EE',
      font: 'cairo',
    },
    loyalty,
    // The preview gets the same answer as the customers' page.
    ordering: true,
    level: 'orders',
    branches,
  });
  // Other files in the same run add branches to this shop and place them on the map.
  const placed = await db.query<{ located: boolean }>(
    'SELECT latitude IS NOT NULL AS located FROM branches WHERE id = ANY($1) ORDER BY id',
    [[ids.branchA, ids.branchA2]],
  );
  assert.deepEqual(
    (branches as { id: string }[]).filter((b) => b.id === ids.branchA || b.id === ids.branchA2),
    [
      { id: ids.branchA, name: 'الزمالك', address: '', located: placed.rows[0]!.located },
      { id: ids.branchA2, name: 'المعادي', address: '', located: placed.rows[1]!.located },
    ],
  );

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
  assert.equal(shown.json().merchant.id, ids.merchantA);
  assert.equal(shown.json().merchant.primary, '#6F3F22');
  assert.equal(shown.json().merchant.font, 'cairo');
  assert.equal(shown.json().menu.categories[0].items[0].price, 4950);
  assert.equal(shown.json().menu.categories[0].items[1].available, false);
  const qr = await app.inject({ url: publicPath + '/qr' });
  assert.equal(qr.statusCode, 200);
  assert.equal(qr.headers['content-type'], 'image/png');
  assert.equal(await decodeQr(qr.rawPayload), url.href);
  const table = await app.inject({ url: publicPath + '/qr?table=12' });
  assert.equal(await decodeQr(table.rawPayload), url.href + '?t=12', 'a table has its own QR');
  assert.equal((await app.inject({ url: publicPath + '/qr?table=1%3Cb%3E' })).statusCode, 422);
  const share = await app.inject({ url: publicPath + '/share.jpg' });
  assert.equal(share.headers['content-type'], 'image/jpeg');
  const picture = await sharp(share.rawPayload).metadata();
  assert.deepEqual([picture.width, picture.height], [1200, 630]);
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
  assert.equal((await app.inject({ url: publicPath + '/share.jpg' })).statusCode, 404);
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
  assert.equal((await write('publish', current.revision, owner, nameless)).statusCode, 422);
  assert.equal((await write('save', current.revision, owner, withPrice(49.5))).statusCode, 422);
  assert.equal((await write('save', current.revision, owner, withPrice(-1))).statusCode, 422);
  const noItems = { ...menu, categories: [{ ...menu.categories[0], items: [] }] };
  assert.equal((await write('publish', current.revision, owner, noItems)).statusCode, 422);
});

const picture = async (width: number, height: number, format: 'png' | 'jpeg' = 'png') => {
  const image = sharp({
    create: { width, height, channels: 3, background: { r: 111, g: 63, b: 34 } },
  });
  return (await (format === 'png' ? image.png() : image.jpeg()).toBuffer()).toString('base64');
};
const upload = (headers: Headers, body: Record<string, unknown>) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/merchants/' + ids.merchantA + '/assets',
    headers,
    payload: body,
  });

test('photos: stored as WebP, shown publicly only while the published menu uses them', async () => {
  const uploaded = await upload(owner, {
    base64: await picture(1600, 1200, 'jpeg'),
    kind: 'photo',
  });
  assert.equal(uploaded.statusCode, 200, uploaded.body);
  const photo = uploaded.json().asset.id as string;
  assert.equal(uploaded.json().asset.mime, 'image/webp');
  assert.equal(uploaded.json().asset.width, 1200, 'shrunk to 1200px on the long side');
  // A photo can never become the logo.
  assert.equal(
    (await upload(owner, { base64: await picture(10, 10), kind: 'photo', publishLogo: true }))
      .statusCode,
    422,
  );
  const ownerCopy = await app.inject({
    url: '/api/v1/merchants/' + ids.merchantA + '/assets/' + photo,
    headers: owner,
  });
  assert.equal(ownerCopy.statusCode, 200);
  assert.equal(ownerCopy.headers['content-type'], 'image/webp');

  const current = (await app.inject({ url: path, headers: owner })).json();
  const code = new URL(current.publicUrl).pathname.split('/').pop()!;
  const image = '/api/v1/public/menus/' + code + '/images/' + photo;
  const offer = {
    id: randomUUID(),
    image: photo,
    title: { ar: 'عرض الصباح', en: '' },
    subtitle: { ar: 'لاتيه وكرواسون', en: '' },
    price: 7000,
    startsOn: '2026-01-01',
    endsOn: '2026-12-31',
  };
  const withPhoto = {
    ...menu,
    categories: [{ ...category, items: [{ ...first, image: photo, featured: true }, second] }],
  };
  const drafted = await write('save', current.revision, owner, withPhoto);
  assert.equal(drafted.statusCode, 200, drafted.body);
  assert.equal((await app.inject({ url: image })).statusCode, 404, 'a draft photo is private');

  const live = await write('publish', drafted.json().revision, owner, {
    ...withPhoto,
    offers: [offer],
  });
  assert.equal(live.statusCode, 200, live.body);
  assert.equal(live.json().live.offers[0].price, 7000);
  const shown = await app.inject({ url: image });
  assert.equal(shown.statusCode, 200);
  assert.equal(shown.headers['content-type'], 'image/webp');
  assert.equal(shown.headers['x-content-type-options'], 'nosniff');
  // An uploaded asset that the menu does not show stays private, even with the right code.
  const unused = (await upload(owner, { base64: await picture(50, 50), kind: 'photo' })).json()
    .asset.id;
  assert.equal(
    (await app.inject({ url: '/api/v1/public/menus/' + code + '/images/' + unused })).statusCode,
    404,
  );

  // Another shop's picture cannot be put in this menu.
  const foreign = await app.inject({
    method: 'POST',
    url: '/api/v1/merchants/' + ids.merchantB + '/assets',
    headers: other,
    payload: { base64: await picture(40, 40), kind: 'photo' },
  });
  assert.equal(foreign.statusCode, 200, foreign.body);
  const stolen = {
    ...menu,
    categories: [{ ...category, items: [{ ...first, image: foreign.json().asset.id }, second] }],
  };
  assert.equal((await write('save', live.json().revision, owner, stolen)).statusCode, 422);
  // Offers that end before they start are refused.
  assert.equal(
    (
      await write('save', live.json().revision, owner, {
        ...withPhoto,
        offers: [{ ...offer, startsOn: '2026-05-02', endsOn: '2026-05-01' }],
      })
    ).statusCode,
    422,
  );

  const off = await write('unpublish', live.json().revision, owner);
  assert.equal(off.statusCode, 200);
  assert.equal((await app.inject({ url: image })).statusCode, 404, 'closed with the menu');
  const back = await write('publish', off.json().revision, owner, withPhoto);
  assert.equal(back.statusCode, 200, back.body);
});

test('a product photo loses its background; a photo without a product is left as it is', async () => {
  const cut = (id: string, headers: Headers) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/merchants/' + ids.merchantA + '/assets/' + id + '/cutout',
      headers,
      payload: {},
    });
  const cup = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#e9e4da"/><path d="M190 180h220l-30 270H220z" fill="#5a2d14"/><ellipse cx="300" cy="180" rx="110" ry="26" fill="#c98a4b"/></svg>',
  );
  const uploaded = await upload(owner, {
    base64: (await sharp(cup).jpeg().toBuffer()).toString('base64'),
    kind: 'photo',
  });
  const photo = uploaded.json().asset.id;
  assert.equal((await cut(photo, other)).statusCode, 404, 'only the shop itself');
  assert.equal((await cut(randomUUID(), owner)).statusCode, 404);
  const done = await cut(photo, owner);
  assert.equal(done.statusCode, 200, done.body);
  const { asset } = done.json();
  assert.ok(asset.width < 320 && asset.height > asset.width, JSON.stringify(asset));
  const plain = await upload(owner, { base64: await picture(400, 400), kind: 'photo' });
  assert.equal((await cut(plain.json().asset.id, owner)).json().asset, null);

  const state = (await app.inject({ url: path, headers: owner })).json();
  const live = await write('publish', state.revision, owner, {
    ...menu,
    layout: 'photo',
    categories: [
      {
        ...category,
        items: [
          {
            ...first,
            image: photo,
            cutout: asset.id,
            tags: ['best'],
            sizes: [
              { name: { ar: 'وسط', en: '' }, price: 4950 },
              { name: { ar: 'كبير', en: '' }, price: 6000 },
            ],
          },
          second,
        ],
      },
    ],
  });
  assert.equal(live.statusCode, 200, live.body);
  const code = new URL(live.json().publicUrl).pathname.split('/').pop()!;
  const image = '/api/v1/public/menus/' + code + '/images/' + asset.id;
  const shown = await app.inject({ url: image + '?size=small' });
  assert.equal(shown.statusCode, 200);
  assert.equal(shown.headers['cache-control'], 'public, max-age=86400', 'phones keep menu photos');
  assert.equal((await sharp(shown.rawPayload).metadata()).hasAlpha, true);
  assert.equal((await app.inject({ url: image + '?size=huge' })).statusCode, 422);
  const gone = await app.inject({ url: image.replace(asset.id, randomUUID()) });
  assert.equal(gone.headers['cache-control'], 'no-store');
});

test('shop identity: one font and logo for every menu; big logos are made small, not refused', async () => {
  const merchant = (
    await app.inject({ url: '/api/v1/merchants/' + ids.merchantA, headers: owner })
  ).json().merchant;
  const huge = await upload(
    { ...owner, 'if-match': String(merchant.revision), 'idempotency-key': randomUUID() },
    { base64: await picture(5000, 5000), publishLogo: true },
  );
  assert.equal(huge.statusCode, 200, huge.body);
  assert.equal(huge.json().asset.width, 1024);
  const patched = await app.inject({
    method: 'PATCH',
    url: '/api/v1/merchants/' + ids.merchantA + '/branding',
    headers: { ...owner, 'if-match': String(huge.json().merchant.revision) },
    payload: {
      name: merchant.name,
      primaryColor: '#123456',
      accentColor: merchant.accent_color,
      surfaceColor: merchant.surface_color,
      template: merchant.template,
      terms: merchant.terms,
      brandFont: 'amiri',
    },
  });
  assert.equal(patched.statusCode, 200, patched.body);
  assert.equal(patched.json().merchant.brand_font, 'amiri');
  const state = (await app.inject({ url: path, headers: owner })).json();
  assert.equal(state.brand.font, 'amiri');
  assert.equal(state.brand.primary, '#123456');
  assert.equal(state.brand.logoAssetId, huge.json().asset.id);
  const code = new URL(state.publicUrl).pathname.split('/').pop()!;
  const shown = (await app.inject({ url: '/api/v1/public/menus/' + code })).json();
  assert.equal(shown.merchant.font, 'amiri');
  assert.equal(shown.merchant.logoAssetId, huge.json().asset.id);
  const logo = await app.inject({
    url: '/api/v1/public/merchants/' + ids.merchantA + '/logos/' + huge.json().asset.id,
  });
  assert.equal(logo.statusCode, 200);
  // An unknown font is refused.
  const bad = await app.inject({
    method: 'PATCH',
    url: '/api/v1/merchants/' + ids.merchantA + '/branding',
    headers: { ...owner, 'if-match': String(patched.json().merchant.revision) },
    payload: {
      name: merchant.name,
      primaryColor: '#123456',
      accentColor: merchant.accent_color,
      surfaceColor: merchant.surface_color,
      template: merchant.template,
      terms: merchant.terms,
      brandFont: 'comic-sans',
    },
  });
  assert.equal(bad.statusCode, 422);
});

test('items still missing a name or a price are kept as a draft and can never be published', async () => {
  const current = (await app.inject({ url: path, headers: owner })).json();
  const live = JSON.stringify(current.live);
  const half = structuredClone(menu) as unknown as {
    categories: { items: Record<string, unknown>[] }[];
  };
  Object.assign(half.categories[0]!.items[0]!, { name: empty, price: 0, needsPrice: true });
  const saved = await write('save', current.revision, owner, half);
  assert.equal(saved.statusCode, 200, saved.body);
  const kept = (await app.inject({ url: path, headers: owner })).json();
  assert.equal(kept.menu.categories[0].items[0].needsPrice, true);
  assert.equal(JSON.stringify(kept.live), live, 'customers still see the published menu');
  assert.equal((await write('publish', kept.revision, owner, half)).statusCode, 422);
  // A name alone is not enough: a price nobody typed is not zero.
  half.categories[0]!.items[0]!.name = { ar: 'لاتيه', en: '' };
  assert.equal((await write('publish', kept.revision, owner, half)).statusCode, 422);
  assert.equal((await write('save', kept.revision, owner)).statusCode, 200);
});
