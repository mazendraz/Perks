import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { buildApp } from '../../apps/api/src/server.js';
import { readConfig } from '../../apps/api/src/config.js';
import { seed } from '../../db/seed.js';
import { login, adminLogin, key } from '../helpers.js';

const c = readConfig(),
  db = new pg.Client({ connectionString: c.DATABASE_MIGRATOR_URL }),
  worker = new pg.Pool({ connectionString: c.WORKER_DATABASE_URL, max: 1 });
const { app } = await buildApp({
  APP_ENV: 'test',
  LOG_LEVEL: 'silent',
  ONBOARDING_INSTAPAY_ADDRESS: 'perks-test@instapay',
});
type Headers = Awaited<ReturnType<typeof login>>;
let admin: Headers, owner: Headers, ownerId: string, ownerEmail: string;
before(async () => {
  await db.connect();
  await seed(db);
  await app.ready();
  admin = await adminLogin(app, db);
  ownerEmail = 'menu-choice-' + randomUUID() + '@nuqta.test';
  owner = await login(app, ownerEmail);
  ownerId = (await db.query('SELECT id FROM users WHERE email=$1', [ownerEmail])).rows[0].id;
});
after(async () => {
  await app.close();
  await worker.end();
  await db.end();
});

const latte = randomUUID();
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
          id: latte,
          name: { ar: 'لاتيه', en: 'Latte' },
          description: empty,
          price: 5000,
          available: true,
        },
      ],
    },
  ],
};

/** A shop with a published menu on a plan; one owner signs in for all of them. */
async function shop(plan: string, addon?: 'menu_display' | 'menu_orders') {
  const mid = (
    await db.query("INSERT INTO merchants(slug,name) VALUES($1,'قهوة الاختيار') RETURNING id", [
      'mc-' + randomUUID().slice(0, 24),
    ])
  ).rows[0].id as string;
  await db.query(
    "INSERT INTO feature_entitlements(merchant_id,plan,max_branches,max_staff,max_programs,max_customers) VALUES($1,'growth',10,40,10,3000)",
    [mid],
  );
  const staff = (
    await db.query(
      "INSERT INTO staff_memberships(merchant_id,user_id,email,name,role) VALUES($1,$2,$3,'Owner','owner') RETURNING id",
      [mid, ownerId, ownerEmail],
    )
  ).rows[0].id;
  const branch = (
    await db.query("INSERT INTO branches(merchant_id,name) VALUES($1,'الفرع') RETURNING id", [mid])
  ).rows[0].id as string;
  await db.query(
    'INSERT INTO staff_branch_grants(merchant_id,staff_id,branch_id) VALUES($1,$2,$3)',
    [mid, staff, branch],
  );
  await db.query(
    'UPDATE entitlement_overrides SET revoked_at=clock_timestamp() WHERE merchant_id=$1 AND revoked_at IS NULL',
    [mid],
  );
  await db.query(
    `UPDATE merchant_subscriptions SET plan_id=(SELECT id FROM plans WHERE key=$2),status='active',trial_ends_at=NULL,
      price_minor=(SELECT amount_minor FROM plan_prices x JOIN plans p ON p.id=x.plan_id WHERE p.key=$2 AND x.billing_period='monthly' AND x.is_active),
      current_period_start=clock_timestamp()-interval '20 days',current_period_end=clock_timestamp()+interval '10 days' WHERE merchant_id=$1`,
    [mid, plan],
  );
  if (addon)
    await db.query(
      `INSERT INTO subscription_addons(merchant_id,key,quantity,unit_amount_minor)
       SELECT $1,a.key,1,a.unit_amount_minor FROM plan_addons a JOIN plans p ON p.id=a.plan_id WHERE p.key=$2 AND a.key=$3`,
      [mid, plan, addon],
    );
  const code = randomBytes(16).toString('hex');
  await db.query(
    'INSERT INTO merchant_menus(merchant_id,public_code,draft,published,revision) VALUES($1,$2,$3::jsonb,$3::jsonb,2)',
    [mid, code, JSON.stringify(menu)],
  );
  return { mid, code, branch };
}
type Shop = Awaited<ReturnType<typeof shop>>;
/** How each screen decided before migration 094, read from the same data. */
const old = async (mid: string) =>
  (
    await db.query<{ page: boolean; screens: boolean; accepts: boolean; level: string }>(
      `SELECT merchant_menu_level($1) AS level,
        merchant_menu_level($1)<>'display' AND merchant_service_open($1) AS page,
        merchant_menu_level($1)<>'display' AS screens,
        merchant_menu_level($1) NOT IN ('display','none') AND merchant_service_open($1) AS accepts`,
      [mid],
    )
  ).rows[0]!;
const order = (s: Shop) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/public/menus/' + s.code + '/orders',
    headers: { origin: c.PUBLIC_APP_ORIGIN },
    payload: {
      visitor: randomUUID(),
      key: randomUUID(),
      token: randomBytes(32).toString('base64url'),
      branch: s.branch,
      label: '4',
      total: 5000,
      lines: [{ item: latte, size: 0, extras: [], count: 1 }],
    },
  });
const get = (url: string) => app.inject({ url: '/api/v1' + url, headers: owner });
async function now(s: Shop) {
  const page = await app.inject({ url: '/api/v1/public/menus/' + s.code });
  const summary = await get('/merchants/' + s.mid + '/menu/summary');
  const editor = await get('/merchants/' + s.mid + '/menu');
  assert.equal(editor.statusCode, 200, editor.body);
  return {
    // Null: the menu is not shown to customers at all.
    page: page.statusCode === 200 ? (page.json().ordering as boolean) : null,
    screens: summary.statusCode === 200 ? (summary.json().ordering as boolean) : null,
    editor: editor.json().ordering as boolean,
    level: editor.json().level as string,
    accepts: (await order(s)).statusCode === 201,
  };
}
const set = (s: Shop, sql: string) =>
  db.query('UPDATE merchant_subscriptions SET ' + sql + ' WHERE merchant_id=$1', [s.mid]);
const selfServe = (s: Shop) =>
  db.query(
    "INSERT INTO merchant_onboarding_drafts(owner_id,merchant_id,details) VALUES($1,$2,'{}'::jsonb)",
    [ownerId, s.mid],
  );

test('every plan state: orders are accepted exactly where they were, and every screen agrees', async () => {
  const plans: [string, ('menu_display' | 'menu_orders')?][] = [
    ['starter'],
    ['starter', 'menu_display'],
    ['starter', 'menu_orders'],
    ['growth'],
    ['growth', 'menu_orders'],
    ['pro'],
    ['scale'],
    ['menu'],
    ['menu_orders'],
  ];
  const states: [string, string][] = [
    ['active', "status='active'"],
    [
      'trialing',
      "status='trialing',trial_ends_at=clock_timestamp()+interval '5 days',current_period_start=NULL,current_period_end=NULL",
    ],
    [
      'trial over, unpaid',
      "status='past_due',past_due_since=clock_timestamp(),trial_ends_at=clock_timestamp()-interval '1 day',current_period_start=NULL,current_period_end=NULL",
    ],
    [
      'paid month over',
      "status='past_due',past_due_since=clock_timestamp(),trial_ends_at=NULL,current_period_start=clock_timestamp()-interval '31 days',current_period_end=clock_timestamp()-interval '1 day'",
    ],
    ['grace', "status='grace'"],
    ['cancelled', "status='cancelled'"],
  ];
  const changed: string[] = [];
  for (const [plan, addon] of plans)
    for (const own of [false, true]) {
      // Self-service shops close unpaid; shops billed by hand stay open.
      const s = await shop(plan, addon);
      if (own) await selfServe(s);
      for (const [name, sql] of states) {
        await set(s, sql);
        const was = await old(s.mid),
          is = await now(s),
          label = [plan, addon ?? '-', own ? 'self-service' : 'billed by hand', name].join(' / ');
        assert.equal(is.accepts, was.accepts, 'no shop gains or loses orders: ' + label);
        assert.equal(is.editor, was.accepts, 'the preview says the same: ' + label);
        assert.equal(is.level, was.level, label);
        if (is.page !== null) {
          assert.equal(is.page, was.page, "the customers' page is unchanged: " + label);
          assert.equal(is.page, is.accepts, 'the page never offers a refused order: ' + label);
        }
        if (is.screens !== null) {
          assert.equal(is.screens, is.accepts, label);
          if (was.screens !== is.screens) changed.push(label);
        }
      }
    }
  // The only screens that change: a shop closed for payment is no longer told that it takes orders.
  assert.ok(changed.length > 0);
  for (const label of changed)
    assert.match(label, /self-service \/ (trial over, unpaid|grace)$|cancelled$/);
  // A shop from before subscriptions keeps ordering.
  const legacy = await shop('starter');
  await db.query('DELETE FROM entitlement_overrides WHERE merchant_id=$1', [legacy.mid]);
  await db.query('DELETE FROM merchant_subscriptions WHERE merchant_id=$1', [legacy.mid]);
  await db.query("UPDATE merchants SET services='both' WHERE id=$1", [legacy.mid]);
  assert.deepEqual(await now(legacy), {
    page: true,
    screens: true,
    editor: true,
    level: 'orders',
    accepts: true,
  });
});

const ask = (s: Shop, plan: string, menuChoice?: string) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/merchants/' + s.mid + '/plan/requests',
    headers: { ...owner, ...key() },
    payload: {
      kind: 'change_plan',
      plan,
      billingPeriod: 'monthly',
      ...(menuChoice ? { menu: menuChoice } : {}),
    },
  });
async function approve(s: Shop, id: string) {
  const url = '/api/v1/platform/merchants/' + s.mid + '/billing';
  const rev = (await app.inject({ url, headers: admin })).json().subscription.revision;
  const r = await app.inject({
    method: 'POST',
    url: url + '/requests/' + id + '/approve',
    headers: { ...admin, ...key(), 'if-match': String(rev) },
    payload: { reason: 'Paid by InstaPay' },
  });
  assert.equal(r.statusCode, 200, r.body);
  return r.json();
}
const change = async (s: Shop, plan: string, menuChoice?: string) => {
  const r = await ask(s, plan, menuChoice);
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().plan.request.menu_choice, menuChoice ?? null);
  return approve(s, r.json().id);
};
const addons = async (s: Shop) =>
  (
    await db.query(
      'SELECT key,unit_amount_minor AS minor FROM subscription_addons WHERE merchant_id=$1 ORDER BY key',
      [s.mid],
    )
  ).rows;
const calendar = () => worker.query('SELECT advance_subscription_states()');
/** Moves the shop's dates into the past, as if the period ended. */
const periodEnds = async (s: Shop) => {
  await set(
    s,
    "pending_effective_at=CASE WHEN pending_effective_at IS NULL THEN NULL ELSE clock_timestamp()-interval '1 minute' END,pending_menu_at=CASE WHEN pending_menu_at IS NULL THEN NULL ELSE clock_timestamp()-interval '1 minute' END",
  );
  await calendar();
};

test('one request brings the plan and ordering together', async () => {
  const s = await shop('starter');
  await change(s, 'growth', 'orders');
  assert.deepEqual(await addons(s), [{ key: 'menu_orders', minor: 29900 }]);
  assert.equal((await now(s)).accepts, true);
  // Without a choice nothing is bought: Growth brings its display menu only.
  const plain = await shop('starter');
  await change(plain, 'growth', 'display');
  assert.deepEqual(await addons(plain), []);
  const is = await now(plain);
  assert.deepEqual([is.level, is.page, is.accepts], ['display', false, false]);
});

test('ordering moves to the price of the new plan', async () => {
  const s = await shop('starter', 'menu_orders');
  await change(s, 'growth', 'orders');
  assert.deepEqual(await addons(s), [{ key: 'menu_orders', minor: 29900 }]);
});

test('a shop that gives up ordering keeps it until its paid period ends', async () => {
  const s = await shop('starter', 'menu_orders');
  await change(s, 'growth', 'display');
  assert.equal((await now(s)).accepts, true, 'still in the paid period');
  const plan = (await get('/merchants/' + s.mid + '/plan')).json();
  assert.equal(plan.subscription.pendingMenu, 'display');
  await calendar();
  assert.equal((await now(s)).accepts, true, 'the calendar does not hurry');
  await periodEnds(s);
  assert.deepEqual(await addons(s), []);
  assert.deepEqual([(await now(s)).level, (await now(s)).accepts], ['display', false]);
});

test('a downgrade keeps the old features to its date, then lands with the chosen menu', async () => {
  const s = await shop('pro');
  await change(s, 'starter', 'orders');
  assert.equal((await now(s)).accepts, true);
  assert.deepEqual(await addons(s), []);
  await periodEnds(s);
  assert.deepEqual(await addons(s), [{ key: 'menu_orders', minor: 44900 }]);
  assert.equal((await now(s)).accepts, true, 'ordering never stopped');
  const shown = await shop('pro');
  await change(shown, 'starter', 'display');
  assert.equal((await now(shown)).accepts, true);
  await periodEnds(shown);
  assert.deepEqual([(await now(shown)).level, (await now(shown)).accepts], ['display', false]);
});

test('a choice for a plan the shop never moved to is dropped', async () => {
  const s = await shop('pro');
  await change(s, 'starter', 'display');
  await set(s, 'pending_plan_id=NULL,pending_effective_at=NULL');
  await periodEnds(s);
  const is = await now(s);
  assert.deepEqual([is.level, is.accepts], ['orders', true]);
});

test('ordering added by the Perks team is not undone by an older waiting choice', async () => {
  const s = await shop('growth', 'menu_orders');
  await change(s, 'growth', 'display');
  const addon = await app.inject({
    method: 'POST',
    url: '/api/v1/merchants/' + s.mid + '/plan/requests',
    headers: { ...owner, ...key() },
    payload: { kind: 'addon', addonKey: 'menu_orders', quantity: 1 },
  });
  assert.equal(addon.statusCode, 200, addon.body);
  await approve(s, addon.json().id);
  await periodEnds(s);
  assert.equal((await now(s)).accepts, true);
});

test('a menu the plan does not offer cannot be asked for', async () => {
  const s = await shop('starter');
  for (const [plan, choice] of [
    ['pro', 'display'],
    ['growth', 'none'],
    ['menu', 'orders'],
  ] as const) {
    const r = await ask(s, plan, choice);
    assert.equal(r.statusCode, 422, plan + ' ' + choice + ' ' + r.body);
  }
  const none = await ask(s, 'starter', 'none');
  assert.equal(none.statusCode, 200, none.body);
});

const subscription = async (s: Shop) =>
  (
    await db.query(
      `SELECT p.key AS plan,x.billing_period AS period,x.price_minor AS minor,x.pending_plan_id IS NOT NULL AS plan_waits,
        x.pending_billing_period AS period_waits FROM merchant_subscriptions x JOIN plans p ON p.id=x.plan_id WHERE x.merchant_id=$1`,
      [s.mid],
    )
  ).rows[0];
const quote = async (s: Shop) =>
  (
    await db.query(
      'SELECT p.key AS plan,q.billing_period AS period,q.amount_minor AS minor,q.duration_days AS days FROM next_period_quote($1) q JOIN plans p ON p.id=q.plan_id',
      [s.mid],
    )
  ).rows[0];
const listPrice = async (plan: string, period: string) =>
  (
    await db.query(
      "SELECT amount_minor AS minor FROM plan_prices x JOIN plans p ON p.id=x.plan_id WHERE p.key=$1 AND x.billing_period=$2 AND x.currency='EGP' AND x.is_active",
      [plan, period],
    )
  ).rows[0].minor as number;

test('a smaller plan chosen in the free trial starts when the trial ends', async () => {
  const s = await shop('pro');
  await set(
    s,
    "status='trialing',trial_ends_at=clock_timestamp()+interval '5 days',current_period_start=NULL,current_period_end=NULL",
  );
  await change(s, 'starter', 'display');
  assert.equal((await now(s)).accepts, true, 'the trial keeps what it had');
  assert.equal((await subscription(s)).plan, 'pro');
  assert.equal((await quote(s)).plan, 'starter');
  await set(s, "trial_ends_at=clock_timestamp()-interval '1 minute'");
  await periodEnds(s);
  assert.equal((await subscription(s)).plan, 'starter');
  assert.equal((await now(s)).level, 'display');
});

test('monthly to annual on the same plan waits for the renewal date, and back takes it away', async () => {
  const s = await shop('growth', 'menu_orders');
  const swap = async (billingPeriod: string) => {
    const r = await app.inject({
      method: 'POST',
      url: '/api/v1/merchants/' + s.mid + '/plan/requests',
      headers: { ...owner, ...key() },
      payload: { kind: 'change_plan', plan: 'growth', billingPeriod },
    });
    assert.equal(r.statusCode, 200, r.body);
    await approve(s, r.json().id);
  };
  const monthly = await listPrice('growth', 'monthly');
  const annual = await listPrice('growth', 'annual');
  await swap('annual');
  let is = await subscription(s);
  assert.deepEqual([is.period, is.minor, is.period_waits], ['monthly', monthly, 'annual']);
  const state = (await get('/merchants/' + s.mid + '/plan')).json().subscription;
  assert.equal(state.pendingBillingPeriod, 'annual');
  assert.ok(state.pendingBillingAt);
  // A year is ten months, for ordering too.
  assert.deepEqual(await quote(s), {
    plan: 'growth',
    period: 'annual',
    minor: annual + 29900 * 10,
    days: 365,
  });
  await swap('monthly');
  assert.equal((await subscription(s)).period_waits, null);
  await swap('annual');
  await set(s, "pending_billing_at=clock_timestamp()-interval '1 minute'");
  await calendar();
  is = await subscription(s);
  assert.deepEqual(
    [is.plan, is.period, is.minor, is.period_waits],
    ['growth', 'annual', annual, null],
  );
  assert.equal((await now(s)).accepts, true, 'ordering is untouched');
});

test('a renewal asks for the plan it renews into, and an older unpaid quote is replaced', async () => {
  const s = await shop('pro');
  await selfServe(s);
  await set(s, "current_period_end=clock_timestamp()+interval '3 days'");
  const billing = '/merchant-onboarding/billing';
  const renew = async () => {
    const r = await app.inject({
      method: 'POST',
      url: '/api/v1' + billing + '/renewal',
      headers: owner,
      payload: { merchantId: s.mid },
    });
    assert.equal(r.statusCode, 200, r.body);
    return r.json().billing;
  };
  const first = await renew();
  assert.equal(first.openRenewal.amount_minor, await listPrice('pro', 'monthly'));
  assert.equal((await renew()).openRenewal.id, first.openRenewal.id, 'asked again, same quote');
  await change(s, 'starter', 'orders');
  const wanted = (await listPrice('starter', 'monthly')) + 44900;
  const shown = (await get(billing + '?merchantId=' + s.mid)).json().billing;
  assert.equal(shown.openRenewal, null, 'the old amount is no longer asked for');
  assert.deepEqual(
    [shown.renewal, shown.renewalPriceMinor, shown.renewalPlan.key],
    ['available', wanted, 'starter'],
  );
  const next = await renew();
  assert.equal(next.openRenewal.amount_minor, wanted);
  assert.equal(
    (
      await db.query(
        'SELECT count(*)::int AS n FROM merchant_onboarding_orders o JOIN merchant_onboarding_drafts d ON d.id=o.draft_id WHERE d.merchant_id=$1',
        [s.mid],
      )
    ).rows[0].n,
    1,
  );
});

const waiting = async (s: Shop) =>
  (
    await db.query(
      'SELECT pending_effective_at AS plan_at,pending_billing_at AS period_at,pending_menu AS menu FROM merchant_subscriptions WHERE merchant_id=$1',
      [s.mid],
    )
  ).rows[0];

test('asking again for a waiting change keeps its date after an early renewal', async () => {
  const s = await shop('pro');
  await change(s, 'starter', 'orders');
  const date = (await waiting(s)).plan_at as Date;
  // The renewal was paid early, at the Starter price.
  await set(s, "current_period_end=current_period_end+interval '30 days'");
  await change(s, 'starter', 'display');
  const is = await waiting(s);
  assert.equal(is.plan_at.toISOString(), date.toISOString());
  assert.equal(is.menu, 'display');
});

test('a waiting menu goes with the plan it was picked for', async () => {
  const back = await shop('pro');
  await change(back, 'starter', 'none');
  assert.equal((await waiting(back)).menu, 'none');
  await change(back, 'pro');
  assert.deepEqual(await waiting(back), { plan_at: null, period_at: null, menu: null });
  // A smaller menu on the same plan is not touched by a new billing period.
  const same = await shop('growth', 'menu_orders');
  await change(same, 'growth', 'display');
  await change(same, 'growth');
  assert.equal((await waiting(same)).menu, 'display');
});

test('a shop that ends with its period is not asked to pay first', async () => {
  const s = await shop('pro');
  await set(s, "current_period_end=clock_timestamp()+interval '3 days'");
  const alert = async () =>
    (await get('/merchants/' + s.mid + '/subscription-alert')).json().alert?.stage ?? null;
  assert.equal(await alert(), 'period_ending');
  await set(s, 'cancel_at_period_end=true');
  assert.equal(await alert(), null);
});
