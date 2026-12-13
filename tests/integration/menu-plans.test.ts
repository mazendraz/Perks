import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { buildApp } from '../../apps/api/src/server.js';
import { readConfig } from '../../apps/api/src/config.js';
import { seed } from '../../db/seed.js';
import { login, adminLogin, key } from '../helpers.js';
import {
  menuAddOn,
  menuExtraBranchPrice,
  menuOnlyPrice,
} from '../../packages/contracts/src/menu-pricing.js';

const c = readConfig(),
  db = new pg.Client({ connectionString: c.DATABASE_MIGRATOR_URL }),
  worker = new pg.Client({ connectionString: c.WORKER_DATABASE_URL });
const { app } = await buildApp({ APP_ENV: 'test', LOG_LEVEL: 'silent' });
let admin: Awaited<ReturnType<typeof login>>;
before(async () => {
  await db.connect();
  await worker.connect();
  await seed(db);
  await app.ready();
  admin = await adminLogin(app, db);
});
after(async () => {
  await app.close();
  await worker.end();
  await db.end();
});

type Headers = Awaited<ReturnType<typeof login>>;
// Login is rate limited per address, so only the tests that act as the owner sign in.
async function shop(plan: string, branchCount = 1, signIn = false) {
  const email = 'billing-admin-' + randomUUID() + '@nuqta.test';
  let owner = {} as Headers;
  if (signIn) owner = await login(app, email);
  else await db.query("INSERT INTO users(email,display_name) VALUES($1,'Owner')", [email]);
  const uid = (await db.query('SELECT id FROM users WHERE email=$1', [email])).rows[0].id;
  const mid = (
    await db.query("INSERT INTO merchants(slug,name) VALUES($1,'Billing admin') RETURNING id", [
      'bad-' + randomUUID().slice(0, 20),
    ])
  ).rows[0].id as string;
  await db.query(
    "INSERT INTO feature_entitlements(merchant_id,plan,max_branches,max_staff,max_programs,max_customers) VALUES($1,'growth',10,40,10,3000)",
    [mid],
  );
  const sid = (
    await db.query(
      "INSERT INTO staff_memberships(merchant_id,user_id,email,name,role) VALUES($1,$2,$3,'Owner','owner') RETURNING id",
      [mid, uid, email],
    )
  ).rows[0].id;
  const branches: string[] = [];
  for (let i = 0; i < branchCount; i++) {
    const b = (
      await db.query(
        'INSERT INTO branches(merchant_id,name,created_at) VALUES($1,$2,clock_timestamp()+make_interval(secs=>$3)) RETURNING id',
        [mid, 'Branch ' + (i + 1), i],
      )
    ).rows[0].id as string;
    branches.push(b);
    await db.query(
      'INSERT INTO staff_branch_grants(merchant_id,staff_id,branch_id) VALUES($1,$2,$3)',
      [mid, sid, b],
    );
  }
  await db.query(
    'UPDATE entitlement_overrides SET revoked_at=clock_timestamp() WHERE merchant_id=$1 AND revoked_at IS NULL',
    [mid],
  );
  await db.query(
    `UPDATE merchant_subscriptions SET plan_id=(SELECT id FROM plans WHERE key=$2),
      price_minor=coalesce((SELECT amount_minor FROM plan_prices x JOIN plans p ON p.id=x.plan_id WHERE p.key=$2 AND x.billing_period='monthly' AND x.is_active),600000),
      status='active',trial_ends_at=NULL,
      current_period_start=clock_timestamp()-interval '25 days',current_period_end=clock_timestamp()+interval '5 days' WHERE merchant_id=$1`,
    [mid, plan],
  );
  return { mid, owner, branches };
}
const billing = async (mid: string) =>
  (
    await app.inject({ url: '/api/v1/platform/merchants/' + mid + '/billing', headers: admin })
  ).json();
async function write(
  mid: string,
  path: string,
  payload: Record<string, unknown>,
  method: 'POST' | 'PUT' = 'POST',
  as: Headers = admin,
) {
  const rev = (await billing(mid)).subscription.revision;
  return app.inject({
    method,
    url: '/api/v1/platform/merchants/' + mid + '/billing' + path,
    headers: { ...as, ...key(), 'if-match': String(rev) },
    payload,
  });
}

const services = async (mid: string) =>
  (await db.query('SELECT services FROM merchants WHERE id=$1', [mid])).rows[0].services as string;
const level = async (mid: string) =>
  (await db.query('SELECT merchant_menu_level($1) AS v', [mid])).rows[0].v as string;

test('the plans follow the menu pricing sheet', async () => {
  const rows = (
    await db.query(
      `SELECT p.key,
        (SELECT enum_value FROM plan_entitlements e WHERE e.plan_id=p.id AND e.key='digital_menu') AS menu,
        (SELECT bool_value FROM plan_entitlements e WHERE e.plan_id=p.id AND e.key='loyalty_card') AS card,
        (SELECT amount_minor FROM plan_prices x WHERE x.plan_id=p.id AND x.billing_period='monthly' AND x.is_active) AS monthly,
        (SELECT amount_minor FROM plan_prices x WHERE x.plan_id=p.id AND x.billing_period='annual' AND x.is_active) AS annual,
        (SELECT jsonb_object_agg(a.key,a.unit_amount_minor) FROM plan_addons a WHERE a.plan_id=p.id AND a.key LIKE 'menu%') AS addons
       FROM plans p WHERE p.key IN ('starter','growth','pro','scale','menu','menu_orders') ORDER BY p.sort_order`,
    )
  ).rows;
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(by.starter.menu, 'none');
  assert.deepEqual(by.starter.addons, { menu_display: 24900, menu_orders: 44900 });
  assert.equal(by.growth.menu, 'display');
  assert.deepEqual(by.growth.addons, { menu_orders: 29900 });
  assert.equal(by.pro.menu, 'orders');
  assert.equal(by.scale.menu, 'orders');
  assert.equal(by.pro.addons, null);
  assert.deepEqual(
    [by.menu.menu, by.menu.card, by.menu.monthly, by.menu.annual],
    ['display', false, 29900, 299000],
  );
  assert.deepEqual(
    [by.menu_orders.menu, by.menu_orders.card, by.menu_orders.monthly, by.menu_orders.annual],
    ['orders', false, 59900, 599000],
  );
  for (const key of ['starter', 'growth', 'pro', 'scale']) assert.equal(by[key].card, true, key);
  // The same prices as the landing page's menu price list.
  assert.equal(by.menu.monthly, menuOnlyPrice.show * 100);
  assert.equal(by.menu_orders.monthly, menuOnlyPrice.order * 100);
  for (const key of ['starter', 'growth', 'pro', 'scale'] as const) {
    const included: Record<string, string[]> = {
      none: [],
      display: ['show'],
      orders: ['show', 'order'],
    };
    const has = included[by[key].menu as string]!;
    for (const kind of ['show', 'order'] as const) {
      const price = menuAddOn[key][kind];
      if (has.includes(kind)) assert.equal(price, 0, key + ' includes ' + kind);
      else
        assert.equal(
          by[key].addons?.[kind === 'show' ? 'menu_display' : 'menu_orders'],
          price * 100,
          key + ' ' + kind,
        );
    }
  }
  const branch = (
    await db.query(
      "SELECT DISTINCT a.unit_amount_minor FROM plan_addons a JOIN plans p ON p.id=a.plan_id WHERE p.key IN ('menu','menu_orders') AND a.key='extra_branch'",
    )
  ).rows;
  assert.deepEqual(branch, [{ unit_amount_minor: menuExtraBranchPrice * 100 }]);
});

test('a Starter shop buys the menu as an add-on; one level at a time, and removing it takes the menu away', async () => {
  const s = await shop('starter');
  assert.equal(await services(s.mid), 'loyalty');
  const display = await write(
    s.mid,
    '/addons/menu_display',
    { quantity: 1, reason: 'Wants the menu' },
    'PUT',
  );
  assert.equal(display.statusCode, 200, display.body);
  assert.equal(await services(s.mid), 'both');
  assert.equal(await level(s.mid), 'display');
  const two = await write(
    s.mid,
    '/addons/menu_display',
    { quantity: 2, reason: 'Two menus' },
    'PUT',
  );
  assert.equal(two.statusCode, 422, 'a menu add-on is one menu');
  const orders = await write(
    s.mid,
    '/addons/menu_orders',
    { quantity: 1, reason: 'Wants ordering' },
    'PUT',
  );
  assert.equal(orders.statusCode, 200, orders.body);
  assert.equal(await level(s.mid), 'orders');
  const kept = (
    await db.query('SELECT key FROM subscription_addons WHERE merchant_id=$1 ORDER BY key', [s.mid])
  ).rows.map((r) => r.key);
  assert.deepEqual(kept, ['menu_orders'], 'ordering replaces the display add-on');
  const off = await write(
    s.mid,
    '/addons/menu_orders',
    { quantity: 0, reason: 'Stopped the menu' },
    'PUT',
  );
  assert.equal(off.statusCode, 200, off.body);
  assert.equal(await services(s.mid), 'loyalty');
  assert.equal(await level(s.mid), 'none');
});

test('Growth includes a display menu; the published menu then has no order list', async () => {
  const s = await shop('growth');
  assert.equal(await services(s.mid), 'both');
  assert.equal(await level(s.mid), 'display');
  await db.query(
    "INSERT INTO merchant_menus(merchant_id,draft,published,revision,public_code) VALUES($1,'{}'::jsonb,'{\"categories\":[]}'::jsonb,2,$2)",
    [s.mid, randomUUID().replaceAll('-', '')],
  );
  const code = (
    await db.query('SELECT public_code FROM merchant_menus WHERE merchant_id=$1', [s.mid])
  ).rows[0].public_code;
  let menu = (await db.query('SELECT published_merchant_menu($1) AS v', [code])).rows[0].v;
  assert.equal(menu.ordering, false);
  const r = await write(s.mid, '/addons/menu_orders', { quantity: 1, reason: 'Ordering' }, 'PUT');
  assert.equal(r.statusCode, 200, r.body);
  menu = (await db.query('SELECT published_merchant_menu($1) AS v', [code])).rows[0].v;
  assert.equal(menu.ordering, true);
});

test('the team setting card, menu or both by hand becomes visible overrides on the plan', async () => {
  const s = await shop('starter');
  const set = (value: string) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/platform/merchants/' + s.mid + '/services',
      headers: { ...admin, ...key() },
      payload: { services: value },
    });
  let r = await set('menu');
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(await services(s.mid), 'menu');
  const active = async () =>
    (
      await db.query(
        "SELECT key, coalesce(bool_value::text, enum_value) AS v FROM entitlement_overrides WHERE merchant_id=$1 AND revoked_at IS NULL AND key IN ('loyalty_card','digital_menu') ORDER BY key",
        [s.mid],
      )
    ).rows.map((x) => x.key + '=' + x.v);
  assert.deepEqual(await active(), ['digital_menu=orders', 'loyalty_card=false']);
  r = await set('loyalty');
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(await services(s.mid), 'loyalty');
  assert.deepEqual(await active(), [], 'Starter already is card only');
  // A plan change keeps them in step: Pro brings the menu.
  await db.query(
    "UPDATE merchant_subscriptions SET plan_id=(SELECT id FROM plans WHERE key='pro') WHERE merchant_id=$1",
    [s.mid],
  );
  assert.equal(await services(s.mid), 'both');
});
