import assert from 'node:assert/strict';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { readConfig } from '../../apps/api/src/config.js';
import { buildApp } from '../../apps/api/src/server.js';
import { seed } from '../../db/seed.js';

// Migration 089 end to end: phone sign-up, what a new shop starts with, and the menu desk
// (cancel, reasons, ready time, undone payment, pause, hours, sold out, sales, unpaid shops).
const c = readConfig();
const db = new pg.Client({ connectionString: c.DATABASE_MIGRATOR_URL });
const { app } = await buildApp({
  APP_ENV: 'test',
  LOG_LEVEL: 'silent',
  ONBOARDING_INSTAPAY_ADDRESS: 'perks-test@instapay',
});
const origin = c.PUBLIC_APP_ORIGIN;
const password = 'Test-merchant-password-12';
type Headers = Record<string, string>;
type Reply = Awaited<ReturnType<typeof app.inject>>;
before(async () => {
  await db.connect();
  await seed(db);
  await app.ready();
});
after(async () => {
  await app.close();
  await db.end();
});
const errorCode = (r: Reply) => r.json().error?.code as string | undefined;
const phone = () => '010' + String(randomInt(10_000_000, 99_999_999));
// Each caller has its own address: sign-up is limited per address.
const address = () => '10.' + [0, 0, 0].map(() => randomInt(1, 254)).join('.');
const register = (body: Record<string, unknown>) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/auth/merchant-register',
    headers: { origin },
    remoteAddress: address(),
    payload: { name: 'صاحب محل', password, locale: 'ar', ...body },
  });
const signIn = (email: string, secret = password) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin },
    remoteAddress: address(),
    payload: { email, password: secret },
  });
const session = (r: Reply): Headers => ({
  cookie: r.cookies.map(({ name, value }) => name + '=' + value).join('; '),
  origin,
  'x-csrf-token': r.json().csrfToken as string,
});
const call = (
  headers: Headers,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  url: string,
  payload?: object,
) =>
  app.inject({
    method,
    url: '/api/v1' + url,
    headers: { ...headers, 'idempotency-key': randomUUID() },
    ...(payload ? { payload } : {}),
  });

test('an owner starts with a phone and a password; no email, no code', async () => {
  const number = phone();
  const created = await register({ phone: number });
  assert.equal(created.statusCode, 201, created.body);
  const me = await call(session(created), 'GET', '/merchant-onboarding/draft');
  assert.ok(me.json().draft);
  // The same number typed another way is the same account.
  const again = await register({ phone: '+20' + number.slice(1) });
  assert.equal(again.statusCode, 409);
  assert.equal(errorCode(again), 'PHONE_ALREADY_REGISTERED');
  for (const typed of [
    number,
    '0020' + number.slice(1),
    number.slice(0, 4) + ' ' + number.slice(4),
  ])
    assert.equal((await signIn(typed)).statusCode, 200, typed);
  assert.equal((await signIn(number, 'wrong-password-1')).statusCode, 401);
  assert.equal((await signIn(phone())).statusCode, 401);
  // Nothing is ever mailed to the placeholder address.
  const mails = await db.query(
    'SELECT count(*)::int AS n FROM auth_mail_outbox o JOIN users u ON u.id=o.user_id WHERE u.login_phone=$1',
    ['+20' + number.slice(1)],
  );
  assert.equal(mails.rows[0].n, 0);
  // The email is added later, once, and then signs in too.
  const headers = session(await signIn(number));
  const email = 'late-' + randomUUID() + '@example.test';
  assert.equal(
    (await call(headers, 'POST', '/me/email', { email: 'owner@bunn.test' })).statusCode,
    409,
  );
  assert.equal((await call(headers, 'POST', '/me/email', { email })).statusCode, 200);
  assert.equal((await call(headers, 'POST', '/me/email', { email })).statusCode, 409);
  assert.equal((await signIn(email)).statusCode, 200);
});

test('sign-up refuses a used email, weak or reserved input, and carries on an unfinished sign-up', async () => {
  const used = await register({ phone: phone(), email: 'owner@bunn.test' });
  assert.equal(errorCode(used), 'EMAIL_ALREADY_REGISTERED');
  assert.equal((await register({ phone: phone(), password: 'short' })).statusCode, 422);
  assert.equal((await register({ phone: '123' })).statusCode, 422);
  assert.equal((await register({ phone: phone(), email: 'x@phone.invalid' })).statusCode, 422);
  // Asked for a code before the form changed, never chose a password.
  const email = 'half-' + randomUUID() + '@example.test';
  await db.query("SELECT start_merchant_signup($1,'Half',$2)", [email, 'ar']);
  assert.equal((await register({ phone: phone(), email })).statusCode, 201);
  assert.equal((await register({ phone: phone(), email })).statusCode, 409);
  // One number, many taps at once: one account.
  const number = phone();
  const taps = await Promise.all(Array.from({ length: 5 }, () => register({ phone: number })));
  assert.equal(taps.filter((r) => r.statusCode === 201).length, 1);
});

const item = randomUUID(),
  second = randomUUID();
const empty = { ar: '', en: '' };
const menu = {
  title: { ar: 'منيو', en: '' },
  description: empty,
  layout: 'photo',
  hero: 'centered',
  categories: [
    {
      id: randomUUID(),
      name: { ar: 'مشروبات', en: '' },
      items: [
        {
          id: item,
          name: { ar: 'لاتيه', en: '' },
          description: empty,
          price: 6500,
          available: true,
        },
        {
          id: second,
          name: { ar: 'شاي', en: '' },
          description: empty,
          price: 2000,
          available: true,
        },
      ],
    },
  ],
};
let owner: Headers, cashier: Headers;
let shop = '',
  branch = '',
  code = '';
const send = (extra: Record<string, unknown> = {}, from = '10.9.9.9') => {
  const body = {
    visitor: randomUUID(),
    key: randomUUID(),
    token: randomBytes(32).toString('base64url'),
    label: '4',
    lines: [{ item, size: 0, extras: [], count: 1 }],
    total: 6500,
    ...extra,
  };
  return app
    .inject({
      method: 'POST',
      url: '/api/v1/public/menus/' + code + '/orders',
      headers: { origin },
      remoteAddress: from,
      payload: body,
    })
    .then((reply) => ({ reply, body }));
};
const follow = async (o: { key: string; token: string }) =>
  (
    await app.inject({
      url: '/api/v1/public/menus/' + code + '/orders/' + o.key,
      headers: { 'x-order-token': o.token },
    })
  ).json();
const move = (who: Headers, id: string, payload: object) =>
  call(who, 'POST', '/merchants/' + shop + '/menu-orders/' + id + '/status', payload);

test('a new shop starts with the owner’s phone, its business type and one stamp an hour', async () => {
  const number = phone();
  owner = session(await register({ phone: number }));
  const draft = (await call(owner, 'POST', '/merchant-onboarding/draft')).json().draft;
  const saved = await call(owner, 'PATCH', '/merchant-onboarding/draft', {
    revision: draft.revision,
    name: 'كافيه الاختبار',
    services: 'both',
    shopType: 'juice',
    setup: {
      branchName: 'المعادي',
      branchAddress: 'شارع 9',
      rewardTitle: 'مشروب',
      threshold: 3,
      cardColor: '#173d37',
    },
    menu,
  });
  assert.equal(saved.statusCode, 200, saved.body);
  await call(owner, 'POST', '/merchant-onboarding/order', {
    planKey: 'starter',
    menuAddon: 'menu_orders',
  });
  const live = await call(owner, 'POST', '/merchant-onboarding/draft/' + draft.id + '/publish', {
    revision: saved.json().draft.revision,
  });
  assert.equal(live.statusCode, 200, live.body);
  shop = live.json().publication.merchantId;
  code = live.json().publication.menuCode;
  const row = (
    await db.query(
      `SELECT m.contact_phone,m.contact_email,m.business_category,m.business_category_confirmed,s.cooldown_minutes,b.id AS branch
       FROM merchants m JOIN stamp_collection_settings s ON s.merchant_id=m.id JOIN branches b ON b.merchant_id=m.id WHERE m.id=$1`,
      [shop],
    )
  ).rows[0];
  branch = row.branch;
  assert.equal(row.contact_phone, '+20' + number.slice(1));
  assert.equal(row.contact_email, '');
  assert.equal(row.business_category, 'cafe');
  assert.equal(row.business_category_confirmed, true);
  assert.equal(row.cooldown_minutes, 60);
  const staff = await call(owner, 'POST', '/merchants/' + shop + '/invitations', {
    email: 'till-' + randomUUID() + '@example.test',
    name: 'يوسف الكاشير',
    role: 'cashier',
    password,
    branchIds: [branch],
    maxQty: 3,
  });
  assert.equal(staff.statusCode, 200, staff.body);
  const team = (await call(owner, 'GET', '/merchants/' + shop + '/staff')).json().staff;
  assert.ok(team.some((s: { name: string }) => s.name === 'يوسف الكاشير'));
  cashier = session(await signIn(staff.json().account.email));
});

test('a customer cancels an untouched order; a rejection says why; the ready time is shown', async () => {
  const a = await send();
  assert.equal(a.reply.statusCode, 201, a.reply.body);
  const cancel = (o: { key: string }, token: string) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/public/menus/' + code + '/orders/' + o.key + '/cancel',
      headers: { origin },
      payload: { token },
    });
  assert.equal((await cancel(a.body, randomBytes(32).toString('base64url'))).statusCode, 404);
  assert.equal((await cancel(a.body, a.body.token)).statusCode, 200);
  assert.equal((await cancel(a.body, a.body.token)).statusCode, 200);
  assert.equal((await follow(a.body)).status, 'cancelled');
  assert.equal((await move(cashier, a.body.key, { status: 'accepted' })).statusCode, 409);

  const b = await send();
  const accepted = await move(cashier, b.body.key, { status: 'accepted', minutes: 15 });
  assert.equal(accepted.statusCode, 200, accepted.body);
  const minutes = (Date.parse((await follow(b.body)).readyAt) - Date.now()) / 60_000;
  assert.ok(minutes > 14 && minutes <= 15.05, String(minutes));
  assert.equal(errorCode(await cancel(b.body, b.body.token)), 'MENU_ORDER_TOO_LATE');
  assert.equal(
    (await move(cashier, b.body.key, { status: 'rejected', reason: 'bored' })).statusCode,
    422,
  );
  await move(cashier, b.body.key, { status: 'rejected', reason: 'sold_out' });
  const told = await follow(b.body);
  assert.equal(told.status, 'rejected');
  assert.equal(told.rejectReason, 'sold_out');
});

test('a mistaken payment is undone while open; today’s money is counted by person', async () => {
  const { body } = await send();
  const pay = (what = '') =>
    call(
      cashier,
      'POST',
      '/merchants/' + shop + '/menu-orders/' + body.key + '/payment' + what,
      {},
    );
  assert.equal((await pay()).json().paid, true);
  assert.equal((await pay('/undo')).json().paid, false);
  assert.equal((await pay()).json().paid, true);
  await move(cashier, body.key, { status: 'accepted' });
  await move(cashier, body.key, { status: 'completed' });
  assert.equal(errorCode(await pay('/undo')), 'MENU_ORDER_PAYMENT_FINAL');
  const waiting = await send();
  const sales = '/merchants/' + shop + '/menu-orders/sales';
  assert.equal((await call(cashier, 'GET', sales)).statusCode, 403);
  const today = (await call(owner, 'GET', sales)).json();
  assert.equal(today.total, 6500);
  assert.equal(today.count, 1);
  assert.equal(today.unpaid, 6500);
  assert.deepEqual(today.staff, [{ name: 'يوسف الكاشير', total: 6500, count: 1 }]);
  await move(cashier, waiting.body.key, { status: 'rejected' });
});

test('the cashier marks an item sold out without touching the owner’s menu', async () => {
  const desk = '/merchants/' + shop + '/menu-desk';
  const before = (await call(owner, 'GET', '/merchants/' + shop + '/menu')).json();
  const marked = await call(cashier, 'POST', desk + '/items/' + item, { soldOut: true });
  assert.equal(marked.statusCode, 200, marked.body);
  assert.equal(marked.json().items.find((i: { id: string }) => i.id === item).soldOut, true);
  const live = (await app.inject({ url: '/api/v1/public/menus/' + code })).json();
  const items = live.menu.categories[0].items;
  assert.deepEqual(
    items.map((i: { id: string; available: boolean }) => [i.id, i.available]),
    [
      [item, false],
      [second, true],
    ],
  );
  assert.equal(errorCode((await send()).reply), 'MENU_ORDER_CHANGED');
  const now = (await call(owner, 'GET', '/merchants/' + shop + '/menu')).json();
  assert.equal(now.revision, before.revision);
  assert.deepEqual(now.menu, before.menu);
  assert.equal(
    (await call(cashier, 'POST', desk + '/items/' + randomUUID(), { soldOut: true })).statusCode,
    404,
  );
  await call(cashier, 'POST', desk + '/items/' + item, { soldOut: false });
  assert.equal((await send()).reply.statusCode, 201);
});

test('orders pause for a branch and follow its hours', async () => {
  const path = '/merchants/' + shop + '/menu-desk/branches/' + branch;
  const state = async () =>
    (await app.inject({ url: '/api/v1/public/menus/' + code })).json().branches[0].orders;
  await call(cashier, 'POST', path + '/pause', { minutes: 30 });
  assert.equal(await state(), 'paused');
  assert.equal(errorCode((await send()).reply), 'MENU_ORDERS_PAUSED');
  const open = (await call(cashier, 'POST', path + '/pause', { minutes: 0 })).json();
  assert.equal(open.branches[0].state, 'paused');
  assert.equal(open.branches[0].pausedUntil, null);
  await call(cashier, 'POST', path + '/pause', { minutes: null });
  assert.equal(await state(), 'open');
  const at = (shift: number) =>
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: 'Africa/Cairo',
    }).format(new Date(Date.now() + shift * 3600_000));
  assert.equal(
    (await call(cashier, 'PUT', path + '/hours', { openAt: at(-1), closeAt: at(1) })).statusCode,
    403,
  );
  // An hour before to an hour after now, which may cross midnight; then the hours just outside it.
  assert.equal(
    (await call(owner, 'PUT', path + '/hours', { openAt: at(-1), closeAt: at(1) })).statusCode,
    200,
  );
  assert.equal(await state(), 'open');
  await call(owner, 'PUT', path + '/hours', { openAt: at(1), closeAt: at(3) });
  assert.equal(await state(), 'closed');
  assert.equal(errorCode((await send()).reply), 'MENU_ORDERS_OUTSIDE_HOURS');
  assert.equal(
    (await call(owner, 'PUT', path + '/hours', { openAt: at(1), closeAt: null })).statusCode,
    422,
  );
  await call(owner, 'PUT', path + '/hours', { openAt: null, closeAt: null });
  assert.equal(await state(), 'open');
});

test('a full shop on one Wi-Fi address orders and follows without being refused', async () => {
  const sent = await Promise.all(Array.from({ length: 40 }, () => send({}, '10.7.7.7')));
  assert.deepEqual([...new Set(sent.map((s) => s.reply.statusCode))], [201]);
  let refused = 0;
  for (let round = 0; round < 12; round++)
    for (const { body } of sent) {
      const r = await app.inject({
        url: '/api/v1/public/menus/' + code + '/orders/' + body.key,
        headers: { 'x-order-token': body.token },
        remoteAddress: '10.7.7.7',
      });
      if (r.statusCode !== 200) refused++;
    }
  assert.equal(refused, 0);
  // One phone repeating itself is still stopped.
  const visitor = randomUUID();
  const flood = await Promise.all(Array.from({ length: 15 }, () => send({ visitor }, '10.7.7.7')));
  assert.ok(flood.filter((s) => s.reply.statusCode === 201).length <= 6);
});

test('an unpaid shop keeps its menu readable and stops taking orders; the owner is reminded once', async () => {
  await call(owner, 'POST', '/me/email', { email: 'pay-' + randomUUID() + '@example.test' });
  const set = (sql: string) =>
    db.query('UPDATE merchant_subscriptions SET ' + sql + ' WHERE merchant_id=$1', [shop]);
  const notices = async () =>
    (
      await db.query(
        "SELECT payload->>'stage' AS stage FROM auth_mail_outbox WHERE kind='subscription_notice' AND dedupe_key LIKE '%'||$1||'%' ORDER BY created_at",
        [shop],
      )
    ).rows.map((r) => r.stage);
  // The first screen says the same to the owner and to the cashier, without the plan or its price.
  const told = async () => {
    const [mine, theirs] = await Promise.all(
      [owner, cashier].map((who) => call(who, 'GET', '/merchants/' + shop + '/subscription-alert')),
    );
    assert.equal(mine!.statusCode, 200, mine!.body);
    assert.deepEqual(theirs!.json(), mine!.json());
    const alert = mine!.json().alert;
    if (alert) assert.deepEqual(Object.keys(alert), ['stage', 'endsAt', 'payBy', 'inReview']);
    return alert;
  };
  await set("trial_ends_at=clock_timestamp()+interval '60 hours'");
  assert.equal(await told(), null);
  await db.query('SELECT queue_subscription_notices()');
  assert.deepEqual(await notices(), [], 'not before two days');
  await set("trial_ends_at=clock_timestamp()+interval '47 hours'");
  await db.query('SELECT queue_subscription_notices()');
  await db.query('SELECT queue_subscription_notices()');
  assert.deepEqual(await notices(), ['trial_ending']);
  assert.equal((await told()).stage, 'trial_ending');
  await set("trial_ends_at=clock_timestamp()-interval '1 hour'");
  await db.query('SELECT advance_subscription_states()');
  await db.query('SELECT queue_subscription_notices()');
  assert.deepEqual(await notices(), ['trial_ending', 'trial_ended']);
  assert.equal((await told()).stage, 'trial_ended');
  const live = await app.inject({ url: '/api/v1/public/menus/' + code });
  assert.equal(live.statusCode, 200);
  assert.equal(live.json().ordering, false);
  assert.equal(errorCode((await send()).reply), 'MENU_ORDERS_CLOSED');

  // A paid period: five days before it ends, when it ends with the last day to pay, and when it stops.
  const calendar = async () => {
    await db.query('SELECT advance_subscription_states()');
    await db.query('SELECT queue_subscription_notices()');
    return (await notices()).slice(2);
  };
  await set(
    "status='active',trial_ends_at=NULL,past_due_since=NULL,grace_ends_at=NULL,current_period_start=clock_timestamp()-interval '24 days',current_period_end=clock_timestamp()+interval '121 hours'",
  );
  assert.deepEqual(await calendar(), [], 'not before five days');
  assert.equal(await told(), null);
  await set("current_period_end=clock_timestamp()+interval '119 hours'");
  assert.deepEqual(await calendar(), ['period_ending']);
  assert.equal((await told()).stage, 'period_ending');
  await set("current_period_end=clock_timestamp()-interval '1 minute'");
  assert.deepEqual(await calendar(), ['period_ending', 'period_ended']);
  assert.notEqual(errorCode((await send()).reply), 'MENU_ORDERS_CLOSED', 'two more days');
  const left = (
    await db.query(
      `SELECT extract(epoch FROM (o.payload->>'payBy')::timestamptz-s.past_due_since)/3600 AS hours
       FROM auth_mail_outbox o JOIN merchant_subscriptions s ON s.merchant_id=$1
       WHERE o.payload->>'stage'='period_ended' AND o.dedupe_key LIKE '%'||$1||'%'`,
      [shop],
    )
  ).rows[0].hours;
  assert.equal(Math.round(Number(left)), 48);
  const ended = await told();
  assert.equal(ended.stage, 'period_ended');
  assert.equal(Math.round((Date.parse(ended.payBy) - Date.now()) / 3_600_000), 48);
  await set("past_due_since=clock_timestamp()-interval '49 hours',grace_ends_at=NULL");
  assert.deepEqual(await calendar(), ['period_ending', 'period_ended', 'stopped']);
  assert.equal((await told()).stage, 'stopped');
  const stranger = session(await register({ phone: phone() }));
  assert.ok(
    (await call(stranger, 'GET', '/merchants/' + shop + '/subscription-alert')).statusCode >= 403,
  );
  assert.equal(errorCode((await send()).reply), 'MENU_ORDERS_CLOSED');
});

test('someone still signed in elsewhere can sign up, and then sign in on /login by phone', async () => {
  const first = await register({ phone: phone() });
  // The old session's cookies come along, without its CSRF token.
  const { cookie } = session(first);
  const number = phone();
  const second = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/merchant-register',
    headers: { origin, cookie: cookie! },
    remoteAddress: address(),
    payload: { name: 'صاحب محل تاني', phone: number, password, locale: 'ar' },
  });
  assert.equal(second.statusCode, 201, second.body);
  const login = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin, cookie: cookie! },
    remoteAddress: address(),
    payload: { email: number, password },
  });
  assert.equal(login.statusCode, 200, login.body);
  // Every other route still refuses a request without the token.
  const refused = await app.inject({
    method: 'POST',
    url: '/api/v1/me/email',
    headers: { origin, cookie: cookie! },
    payload: { email: 'x@example.test' },
  });
  assert.equal(refused.statusCode, 403);
});
