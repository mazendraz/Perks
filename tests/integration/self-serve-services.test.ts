import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { readConfig } from '../../apps/api/src/config.js';
import { buildApp } from '../../apps/api/src/server.js';
import { seed } from '../../db/seed.js';
import { defaultMerchantTerms } from '../../packages/contracts/src/provisioning.js';
import { unseal } from '../../apps/api/src/outbox.js';

// Self sign-up for the loyalty card, the digital menu, or both (migration 086).
const c = readConfig(),
  db = new pg.Client({ connectionString: c.DATABASE_MIGRATOR_URL });
const { app } = await buildApp({
  APP_ENV: 'test',
  LOG_LEVEL: 'silent',
  ONBOARDING_INSTAPAY_ADDRESS: 'perks-test@instapay',
});
before(async () => {
  await db.connect();
  await seed(db);
  await app.ready();
});
after(async () => {
  await app.close();
  await db.end();
});

// Each owner signs up from their own address: sign-up is limited per address.
let owners = 0;
async function newOwner() {
  const remoteAddress = '10.20.0.' + ++owners;
  const origin = c.PUBLIC_APP_ORIGIN;
  const email = 'owner-' + randomUUID() + '@example.test';
  const asked = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/merchant-signup',
    headers: { origin },
    remoteAddress,
    payload: { email, name: 'New merchant', locale: 'ar' },
  });
  assert.equal(asked.statusCode, 202, asked.body);
  const mail = (
    await db.query(
      `SELECT o.payload FROM auth_mail_outbox o JOIN users u ON u.id=o.user_id
       WHERE u.email=$1 AND o.kind='email_verification' ORDER BY o.created_at DESC LIMIT 1`,
      [email],
    )
  ).rows[0];
  const verified = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/merchant-signup/verify',
    headers: { origin },
    remoteAddress,
    payload: { email, code: unseal(mail.payload.encryptedCode, c.AUTH_PEPPER) },
  });
  assert.equal(verified.statusCode, 200, verified.body);
  const signedIn = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/password/reset',
    headers: { origin },
    remoteAddress,
    payload: { token: verified.json().passwordToken, password: 'Test-merchant-password-12' },
  });
  assert.equal(signedIn.statusCode, 200, signedIn.body);
  return {
    cookie: signedIn.cookies.map(({ name, value }) => name + '=' + value).join('; '),
    origin,
    'x-csrf-token': signedIn.json().csrfToken as string,
  };
}

const draftUrl = '/api/v1/merchant-onboarding/draft';
const menu = {
  title: { ar: 'قهوة ركن', en: '' },
  description: { ar: '', en: '' },
  layout: 'photo',
  hero: 'centered',
  categories: [
    {
      id: randomUUID(),
      name: { ar: 'قهوة', en: '' },
      items: [
        {
          id: randomUUID(),
          name: { ar: 'إسبريسو', en: '' },
          description: { ar: '', en: '' },
          price: 4500,
          available: true,
        },
      ],
    },
  ],
};

/** Fills a draft, quotes the plan (and menu add-on) and goes live on the free trial. */
async function signUp(
  services: 'loyalty' | 'menu' | 'both',
  planKey: string,
  menuAddon: string | null,
  extra: Record<string, unknown> = {},
  branchPlace: Record<string, unknown> = { branchAddress: 'شارع التسعين' },
) {
  const headers = await newOwner();
  const created = (await app.inject({ method: 'POST', url: draftUrl, headers })).json().draft;
  const setup: Record<string, unknown> = {
    branchName: 'الفرع الرئيسي',
    ...branchPlace,
    cardColor: '#234d40',
  };
  if (services !== 'menu') Object.assign(setup, { rewardTitle: 'قهوة مجانية', threshold: 6 });
  const saved = await app.inject({
    method: 'PATCH',
    url: draftUrl,
    headers,
    payload: {
      name: 'قهوة ركن',
      setup,
      services,
      shopType: 'cafe',
      ...(services !== 'loyalty' ? { menu } : {}),
      ...extra,
      revision: created.revision,
    },
  });
  assert.equal(saved.statusCode, 200, saved.body);
  const order = await app.inject({
    method: 'POST',
    url: '/api/v1/merchant-onboarding/order',
    headers,
    payload: { planKey, menuAddon },
  });
  assert.equal(order.statusCode, 200, order.body);
  const draft = saved.json().draft;
  const published = await app.inject({
    method: 'POST',
    url: draftUrl + '/' + draft.id + '/publish',
    headers,
    payload: { revision: draft.revision },
  });
  assert.equal(published.statusCode, 200, published.body);
  const publication = published.json().publication;
  const shop = (
    await db.query(
      `SELECT m.services, p.key AS plan, s.status, s.price_minor,
              (SELECT count(*)::int FROM programs WHERE merchant_id=m.id) AS programs,
              (SELECT count(*)::int FROM placements WHERE merchant_id=m.id) AS placements,
              (SELECT published IS NOT NULL FROM merchant_menus WHERE merchant_id=m.id) AS menu_live,
              (SELECT array_agg(key ORDER BY key) FROM subscription_addons WHERE merchant_id=m.id) AS addons
       FROM merchants m JOIN merchant_subscriptions s ON s.merchant_id=m.id
       JOIN plans p ON p.id=s.plan_id WHERE m.id=$1`,
      [publication.merchantId],
    )
  ).rows[0];
  return { headers, publication, shop, order: order.json().order, draft };
}

test('a new card shop starts with the standard terms, which its owner can see and clear', async () => {
  const { headers, publication, draft } = await signUp('loyalty', 'starter', null);
  const url = '/api/v1/merchants/' + publication.merchantId;
  const { merchant } = (await app.inject({ url, headers })).json();
  assert.equal(merchant.terms, defaultMerchantTerms);
  const cleared = await app.inject({
    method: 'PATCH',
    url: url + '/branding',
    headers: { ...headers, 'if-match': String(merchant.revision) },
    payload: { terms: '' },
  });
  assert.equal(cleared.statusCode, 200, cleared.body);
  // The same publish sent again must not bring back what the owner removed.
  await app.inject({
    method: 'POST',
    url: draftUrl + '/' + draft.id + '/publish',
    headers,
    payload: { revision: draft.revision },
  });
  assert.equal((await app.inject({ url, headers })).json().merchant.terms, '');
  // A menu-only shop has no card to join, so it gets none.
  const menuShop = await signUp('menu', 'menu', null);
  assert.equal(
    (
      await app.inject({
        url: '/api/v1/merchants/' + menuShop.publication.merchantId,
        headers: menuShop.headers,
      })
    ).json().merchant.terms,
    '',
  );
});

test('the plans list sells the card plans, the menu plans and the menu add-ons', async () => {
  const headers = await newOwner();
  const plans = (await app.inject({ url: '/api/v1/merchant-onboarding/plans', headers })).json();
  assert.deepEqual(plans.plans.map((p: { plan_key: string }) => p.plan_key).sort(), [
    'growth',
    'menu',
    'menu_orders',
    'pro',
    'starter',
  ]);
  assert.deepEqual(
    plans.menuAddons.map(
      (a: { plan_key: string; addon_key: string; amount_minor: number }) =>
        a.plan_key + ':' + a.addon_key + ':' + a.amount_minor,
    ),
    ['starter:menu_display:24900', 'starter:menu_orders:44900', 'growth:menu_orders:29900'],
  );
  assert.equal(plans.trialDays, 14);
});

test('a card-only sign-up gets the card, its program and enrollment QR, and no menu', async () => {
  const { publication, shop } = await signUp('loyalty', 'starter', null);
  assert.equal(publication.services, 'loyalty');
  assert.equal(shop.services, 'loyalty');
  assert.equal(shop.status, 'trialing');
  assert.equal(shop.programs, 1);
  assert.equal(shop.placements, 1);
  assert.equal(shop.menu_live, null);
  assert.ok(publication.code);
  assert.equal(publication.menuCode, undefined);
});

test('a menu-only sign-up gets a live menu, no program and no enrollment QR', async () => {
  const { publication, shop } = await signUp('menu', 'menu', null);
  assert.equal(publication.services, 'menu');
  assert.equal(shop.services, 'menu');
  assert.equal(shop.plan, 'menu');
  assert.equal(shop.price_minor, 29900);
  assert.equal(shop.programs, 0);
  assert.equal(shop.placements, 0);
  assert.equal(publication.code, null);
  assert.equal(shop.menu_live, true);
  // The ready screen links the live menu and its QR.
  assert.match(publication.menuCode, /^[0-9a-f]{32}$/);
  const qr = await app.inject({ url: '/api/v1/public/menus/' + publication.menuCode + '/qr' });
  assert.equal(qr.statusCode, 200);
  assert.equal(qr.headers['content-type'], 'image/png');
});

test('card and menu on Starter: the add-on is its own row and the renewal charges both', async () => {
  const { headers, publication, shop, order } = await signUp('both', 'starter', 'menu_display');
  assert.equal(order.amount_minor, 50000 + 24900);
  assert.equal(order.menu_addon, 'menu_display');
  assert.equal(shop.services, 'both');
  assert.equal(shop.price_minor, 50000);
  assert.deepEqual(shop.addons, ['menu_display']);
  assert.equal(shop.programs, 1);
  assert.equal(shop.menu_live, true);
  const billing = await app.inject({
    url: '/api/v1/merchant-onboarding/billing?merchantId=' + publication.merchantId,
    headers,
  });
  assert.equal(billing.statusCode, 200, billing.body);
  assert.equal(billing.json().billing.renewalPriceMinor, 74900);
  const renewal = await app.inject({
    method: 'POST',
    url: '/api/v1/merchant-onboarding/billing/renewal',
    headers,
    payload: { merchantId: publication.merchantId },
  });
  assert.equal(renewal.statusCode, 200, renewal.body);
  const due = (
    await db.query(
      "SELECT o.amount_minor FROM merchant_onboarding_orders o JOIN merchant_onboarding_drafts d ON d.id=o.draft_id WHERE d.merchant_id=$1 AND o.purpose='renewal'",
      [publication.merchantId],
    )
  ).rows[0];
  assert.equal(due.amount_minor, 74900);
});

test('Growth includes the display menu: a card sign-up on Growth gets both', async () => {
  const { shop } = await signUp('loyalty', 'growth', null);
  assert.equal(shop.services, 'both');
  assert.equal(shop.menu_live, null);
});

test('a menu add-on a plan does not sell is refused, and a card shop needs its reward', async () => {
  const headers = await newOwner();
  const created = (await app.inject({ method: 'POST', url: draftUrl, headers })).json().draft;
  const saved = await app.inject({
    method: 'PATCH',
    url: draftUrl,
    headers,
    payload: {
      name: 'محل',
      setup: { branchName: 'فرع', branchAddress: 'عنوان', cardColor: '#234d40' },
      services: 'loyalty',
      revision: created.revision,
    },
  });
  assert.equal(saved.statusCode, 200, saved.body);
  const wrong = await app.inject({
    method: 'POST',
    url: '/api/v1/merchant-onboarding/order',
    headers,
    payload: { planKey: 'pro', menuAddon: 'menu_display' },
  });
  assert.equal(wrong.statusCode, 422, wrong.body);
  const order = await app.inject({
    method: 'POST',
    url: '/api/v1/merchant-onboarding/order',
    headers,
    payload: { planKey: 'starter' },
  });
  assert.equal(order.statusCode, 200, order.body);
  const draft = saved.json().draft;
  const published = await app.inject({
    method: 'POST',
    url: draftUrl + '/' + draft.id + '/publish',
    headers,
    payload: { revision: draft.revision },
  });
  assert.equal(published.statusCode, 422, published.body);
});

test('a sign-up menu cannot carry photos', async () => {
  const headers = await newOwner();
  const created = (await app.inject({ method: 'POST', url: draftUrl, headers })).json().draft;
  const withPhoto = structuredClone(menu);
  (withPhoto.categories[0]!.items[0] as Record<string, unknown>).image = randomUUID();
  const saved = await app.inject({
    method: 'PATCH',
    url: draftUrl,
    headers,
    payload: { name: 'محل', menu: withPhoto, revision: created.revision },
  });
  assert.equal(saved.statusCode, 422, saved.body);
});

test('the first branch goes live with its place on the map, or without one', async () => {
  const place = { latitude: 29.9602, longitude: 31.2569 };
  for (const [setup, expected] of [
    [{ branchLocation: place }, place],
    [{}, { latitude: null, longitude: null }],
  ] as const) {
    const { publication } = await signUp('loyalty', 'starter', null, {}, setup);
    const branch = (
      await db.query('SELECT latitude,longitude,address FROM branches WHERE merchant_id=$1', [
        publication.merchantId,
      ])
    ).rows[0];
    assert.deepEqual(branch, { ...expected, address: '' });
  }
});

test('an owner signing up can look a place up; a refused field says what it allows', async () => {
  const headers = await newOwner();
  const look = () =>
    app.inject({
      method: 'POST',
      url: '/api/v1/merchant-onboarding/maps/resolve',
      headers,
      payload: { url: 'https://example.com/x' },
    });
  assert.equal((await look()).statusCode, 422);
  const draft = (await app.inject({ method: 'POST', url: draftUrl, headers })).json().draft;
  const refused = await app.inject({
    method: 'PATCH',
    url: draftUrl,
    headers,
    payload: {
      name: 'محل',
      revision: draft.revision,
      setup: { branchName: 'ف', cardColor: '#234d40' },
    },
  });
  assert.equal(refused.statusCode, 422);
  assert.deepEqual(refused.json().error.fields, [
    { path: 'setup.branchName', code: 'too_small', limit: 2, of: 'string' },
  ]);
});
