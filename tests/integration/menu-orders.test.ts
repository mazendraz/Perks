import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { buildApp } from '../../apps/api/src/server.js';
import { readConfig } from '../../apps/api/src/config.js';
import { ids, seed } from '../../db/seed.js';
import { enrollmentTerms, key, login } from '../helpers.js';

// Orders from the live menu end to end: branch, price, repeat sends, branch-scoped
// team screens, payment, the loyalty stamp and its daily limit, and open orders past the screen.
const config = readConfig();
const db = new pg.Client({ connectionString: config.DATABASE_MIGRATOR_URL });
const { app } = await buildApp({ APP_ENV: 'test', LOG_LEVEL: 'silent' });
const menuPath = '/api/v1/merchants/' + ids.merchantA + '/menu';
const staffOrders = '/api/v1/merchants/' + ids.merchantA + '/menu-orders';
const empty = { ar: '', en: '' };
const latte = randomUUID();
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
// The second branch sits in central Cairo with a 75 m zone.
const place = { latitude: 30.0444, longitude: 31.2357 };
type Headers = Record<string, string>;
let owner: Headers, cashier: Headers, holder: Headers, stranger: Headers;
let code = '';
let membershipId = '';

before(async () => {
  await db.connect();
  await seed(db);
  await db.query("UPDATE merchants SET services='both' WHERE id=$1", [ids.merchantA]);
  await db.query('DELETE FROM merchant_menus WHERE merchant_id=$1', [ids.merchantA]);
  await db.query(
    "UPDATE branches SET status='active', latitude=NULL, longitude=NULL WHERE merchant_id=$1",
    [ids.merchantA],
  );
  await db.query(
    'UPDATE branches SET latitude=$2, longitude=$3, geofence_radius_m=75 WHERE id=$1',
    [ids.branchA2, place.latitude, place.longitude],
  );
  await db.query(
    'UPDATE stamp_collection_settings SET require_cashier=true, collections_per_day=NULL, stamps_per_day=NULL, cooldown_minutes=0, default_stamps=1, max_accuracy_m=100 WHERE merchant_id=$1',
    [ids.merchantA],
  );
  await app.ready();
  owner = await login(app, 'owner@bunn.test');
  cashier = await login(app, 'cashier@bunn.test');
  holder = await login(app, 'order-holder-' + randomUUID() + '@nuqta.test');
  stranger = await login(app, 'order-stranger-' + randomUUID() + '@nuqta.test');
  const joined = await app.inject({
    method: 'POST',
    url: '/api/v1/me/memberships',
    headers: { ...holder, ...key() },
    payload: {
      merchantId: ids.merchantA,
      programId: '40000000-0000-4000-8000-000000000001',
      programVersionId: '50000000-0000-4000-8000-000000000001',
      alias: 'Menu order holder',
      acceptedTerms: true,
      acceptedTermsHash: await enrollmentTerms(app, '40000000-0000-4000-8000-000000000001'),
      branchId: ids.branchA,
    },
  });
  assert.equal(joined.statusCode, 200, joined.body);
  membershipId = joined.json().membershipId as string;
  assert.ok(membershipId, joined.body);
  const { revision } = (await app.inject({ url: menuPath, headers: owner })).json();
  const published = await app.inject({
    method: 'PUT',
    url: menuPath,
    headers: { ...owner, 'if-match': String(revision) },
    payload: { action: 'publish', menu },
  });
  assert.equal(published.statusCode, 200, published.body);
  code = new URL(published.json().publicUrl).pathname.split('/').pop()!;
});
after(async () => {
  await db.query('UPDATE branches SET latitude=NULL, longitude=NULL WHERE id=$1', [ids.branchA2]);
  await db.query(
    'UPDATE stamp_collection_settings SET collections_per_day=NULL WHERE merchant_id=$1',
    [ids.merchantA],
  );
  await app.close();
  await db.end();
});

const token = () => randomBytes(32).toString('base64url');
const line = { item: latte, size: 0, extras: [], count: 2 };
function send(extra: Record<string, unknown> = {}) {
  const body = {
    visitor: randomUUID(),
    key: randomUUID(),
    token: token(),
    label: 'Table 4',
    lines: [line],
    total: 10000,
    ...extra,
  };
  return {
    body,
    reply: app.inject({
      method: 'POST',
      url: '/api/v1/public/menus/' + code + '/orders',
      headers: { origin: config.PUBLIC_APP_ORIGIN },
      payload: body,
    }),
  };
}
const errorCode = (r: { json: () => { error?: { code?: string } } }) => r.json().error?.code;
const list = async (headers: Headers) => {
  const r = await app.inject({ url: staffOrders, headers });
  assert.equal(r.statusCode, 200, r.body);
  return r.json() as {
    orders: { id: string; number: number; branchId: string; paid: boolean; status: string }[];
    openCount: number;
    finished: { id: string }[];
  };
};
const act = (headers: Headers, id: string, what: string) =>
  app.inject({
    method: 'POST',
    url: staffOrders + '/' + id + (what === 'paid' ? '/payment' : '/status'),
    headers,
    payload: what === 'paid' ? {} : { status: what },
  });
const stamp = (id: string, orderToken: string, idempotency = randomUUID()) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/me/menu-orders/' + id + '/stamp',
    headers: { ...holder, 'idempotency-key': idempotency },
    payload: { code, token: orderToken, membershipId },
  });
const awards = async () =>
  Number(
    (
      await db.query(
        "SELECT count(*) AS n FROM loyalty_transactions WHERE membership_id=$1 AND type='award' AND source='order'",
        [membershipId],
      )
    ).rows[0].n,
  );

test('the live menu lists its branches; each branch has its own QR', async () => {
  const shown = (await app.inject({ url: '/api/v1/public/menus/' + code })).json();
  // Earlier files in a full run may add branches; these two are the ones this file relies on.
  const located = new Map(
    shown.branches.map((b: { id: string; located: boolean }) => [b.id, b.located]),
  );
  assert.equal(located.get(ids.branchA), false);
  assert.equal(located.get(ids.branchA2), true);
  assert.ok(!located.has(ids.branchB), "another shop's branches are not listed");
  const qr = (branch: string) =>
    app.inject({ url: '/api/v1/public/menus/' + code + '/qr?branch=' + branch });
  assert.equal((await qr(ids.branchA)).statusCode, 200);
  assert.equal((await qr(ids.branchB)).statusCode, 404, "another shop's branch has no QR here");
});

test('an order needs a branch of this shop, the price the customer saw, and the branch zone', async () => {
  assert.equal(errorCode(await send().reply), 'MENU_ORDER_BRANCH_REQUIRED');
  assert.equal(
    errorCode(await send({ branch: ids.branchB }).reply),
    'MENU_ORDER_BRANCH_UNAVAILABLE',
  );
  // The price went from 50 to 60 while the order was open: no order until the new total is agreed.
  const changed = await send({ branch: ids.branchA, total: 8000 }).reply;
  assert.equal(changed.statusCode, 409);
  assert.equal(errorCode(changed), 'MENU_ORDER_PRICE_CHANGED');
  // The second branch is on the map, but where the phone is never turns an order away: positions
  // are too rough for that, and the team accepts each order first. An older page may still send one.
  const far = await send({
    branch: ids.branchA2,
    location: { latitude: place.latitude + 0.01, longitude: place.longitude, accuracy: 400 },
  }).reply;
  assert.equal(far.statusCode, 201, far.body);
  // Sent without choosing: the closest branch on the map. The other one has no place yet, so away
  // from this branch it is only a suggestion; another shop's branch is never an answer.
  const nearest = async (location: object) =>
    (
      await app.inject({
        method: 'POST',
        url: '/api/v1/public/menus/' + code + '/nearest-branch',
        headers: { origin: config.PUBLIC_APP_ORIGIN },
        payload: { location, branches: [ids.branchA, ids.branchA2, ids.branchB] },
      })
    ).json();
  assert.deepEqual(await nearest({ ...place, accuracy: 20 }), {
    branchId: ids.branchA2,
    sure: true,
  });
  assert.deepEqual(await nearest({ latitude: 30.2, longitude: 31.3, accuracy: 20 }), {
    branchId: ids.branchA2,
    sure: false,
  });
  const inside = await send({ branch: ids.branchA2 }).reply;
  assert.equal(inside.statusCode, 201, inside.body);
  assert.equal(inside.json().branchName, 'المعادي');
});

test('numbers count per branch, and a resend after a lost answer is the same order', async () => {
  const first = send({ branch: ids.branchA });
  const placed = await first.reply;
  assert.equal(placed.statusCode, 201, placed.body);
  const again = await app.inject({
    method: 'POST',
    url: '/api/v1/public/menus/' + code + '/orders',
    headers: { origin: config.PUBLIC_APP_ORIGIN },
    payload: first.body,
  });
  assert.equal(again.statusCode, 200);
  assert.equal(again.json().id, placed.json().id);
  assert.equal(
    Number(
      (await db.query('SELECT count(*) AS n FROM menu_orders WHERE id=$1', [placed.json().id]))
        .rows[0].n,
    ),
    1,
  );
  const numbers = (
    await db.query<{ branch_id: string; number: number }>(
      'SELECT branch_id, number FROM menu_orders WHERE merchant_id=$1 AND branch_id IS NOT NULL ORDER BY created_at',
      [ids.merchantA],
    )
  ).rows;
  assert.deepEqual(
    numbers.map((r) => [r.branch_id, r.number]),
    [
      [ids.branchA2, 1],
      [ids.branchA2, 2],
      [ids.branchA, 1],
    ],
  );
});

test("staff see and move only their own branch's orders; the owner sees every branch", async () => {
  const mine = await list(cashier);
  assert.ok(mine.orders.length > 0);
  assert.ok(mine.orders.every((o) => o.branchId === ids.branchA));
  const all = await list(owner);
  assert.deepEqual(
    [...new Set(all.orders.map((o) => o.branchId))].sort(),
    [ids.branchA, ids.branchA2].sort(),
  );
  const elsewhere = all.orders.find((o) => o.branchId === ids.branchA2)!;
  assert.equal((await act(cashier, elsewhere.id, 'accepted')).statusCode, 404);
  assert.equal((await act(cashier, elsewhere.id, 'paid')).statusCode, 404);
});

test('payment is recorded once; hand-over needs it; a paid order is not rejected', async () => {
  const sent = send({ branch: ids.branchA });
  const id = (await sent.reply).json().id as string;
  const early = await act(cashier, id, 'completed');
  assert.equal(early.statusCode, 409);
  assert.equal(errorCode(early), 'MENU_ORDER_STATE', 'a new order is accepted first');
  assert.equal((await act(cashier, id, 'accepted')).statusCode, 200);
  const unpaid = await act(cashier, id, 'completed');
  assert.equal(unpaid.statusCode, 409);
  assert.equal(errorCode(unpaid), 'MENU_ORDER_NOT_PAID');
  // Two cashiers tap "Paid" at the same moment: one payment, the same time for both.
  const [a, b] = await Promise.all([act(cashier, id, 'paid'), act(owner, id, 'paid')]);
  assert.equal(a.statusCode, 200, a.body);
  assert.equal(b.statusCode, 200, b.body);
  assert.equal(a.json().paidAt, b.json().paidAt);
  assert.equal(
    Number(
      (
        await db.query(
          "SELECT count(*) AS n FROM audit_events WHERE action='menu_order.paid' AND target_id=$1",
          [id],
        )
      ).rows[0].n,
    ),
    1,
  );
  const refused = await act(cashier, id, 'rejected');
  assert.equal(refused.statusCode, 409);
  assert.equal(errorCode(refused), 'MENU_ORDER_PAID');
  const done = await act(cashier, id, 'completed');
  assert.equal(done.statusCode, 200, done.body);
  const followed = await app.inject({
    url: '/api/v1/public/menus/' + code + '/orders/' + id,
    headers: { 'x-order-token': sent.body.token },
  });
  assert.equal(followed.json().paid, true);
  assert.equal(followed.json().status, 'completed');
  assert.equal(followed.json().branchName, 'الزمالك');
});

test('a paid order adds exactly one stamp to the customer’s own card', async () => {
  const sent = send({ branch: ids.branchA });
  const id = (await sent.reply).json().id as string;
  const notPaid = await stamp(id, sent.body.token);
  assert.equal(notPaid.statusCode, 200, notPaid.body);
  assert.deepEqual(notPaid.json(), { outcome: 'not_eligible', reason: 'not_paid' });
  await act(cashier, id, 'accepted');
  await act(cashier, id, 'paid');
  // The order's secret proves it is the customer's order; someone else's card cannot take it.
  assert.equal((await stamp(id, token())).statusCode, 404);
  const foreign = await app.inject({
    method: 'POST',
    url: '/api/v1/me/menu-orders/' + id + '/stamp',
    headers: { ...stranger, ...key() },
    payload: { code, token: sent.body.token, membershipId },
  });
  assert.equal(foreign.statusCode, 404);
  const before = await awards();
  const retryKey = randomUUID();
  const first = await stamp(id, sent.body.token, retryKey);
  assert.equal(first.statusCode, 200, first.body);
  assert.equal(first.json().outcome, 'awarded');
  // The same tap retried after a lost answer returns the same stamp.
  const replay = await stamp(id, sent.body.token, retryKey);
  assert.equal(replay.json().transactionId, first.json().transactionId);
  // A new tap on the same order gives nothing more.
  assert.deepEqual((await stamp(id, sent.body.token)).json(), {
    outcome: 'not_eligible',
    reason: 'already_stamped',
  });
  assert.equal(await awards(), before + 1);
  const followed = await app.inject({
    url: '/api/v1/public/menus/' + code + '/orders/' + id,
    headers: { 'x-order-token': sent.body.token },
  });
  assert.equal(followed.json().stamped, true);
});

test('order stamps share the daily limit with every other visit stamp', async () => {
  await db.query(
    'UPDATE stamp_collection_settings SET collections_per_day=1 WHERE merchant_id=$1',
    [ids.merchantA],
  );
  const sent = send({ branch: ids.branchA });
  const id = (await sent.reply).json().id as string;
  await act(cashier, id, 'accepted');
  await act(cashier, id, 'paid');
  const limited = await stamp(id, sent.body.token);
  assert.equal(limited.json().outcome, 'not_eligible');
  assert.equal(limited.json().reason, 'limit_reached');
  await db.query(
    'UPDATE stamp_collection_settings SET collections_per_day=NULL WHERE merchant_id=$1',
    [ids.merchantA],
  );
});

const undo = (headers: Headers, id: string) =>
  app.inject({
    method: 'POST',
    url: staffOrders + '/' + id + '/payment/undo',
    headers,
    payload: {},
  });
const balance = async () =>
  (await db.query('SELECT balance FROM loyalty_accounts WHERE membership_id=$1', [membershipId]))
    .rows[0].balance as number;
/** Stamps this order gave that are still on the card. */
const kept = async () =>
  Number(
    (
      await db.query(
        `SELECT count(*) AS n FROM loyalty_transactions t WHERE t.membership_id=$1 AND t.type='award' AND t.source='order'
         AND NOT EXISTS(SELECT 1 FROM correction_requests c WHERE c.original_transaction_id=t.id AND c.status='applied')`,
        [membershipId],
      )
    ).rows[0].n,
  );

test('undoing a payment takes its stamp back; paid again, the order still gives one stamp', async () => {
  // The day has room for exactly one more: the stamp taken back must not use it up.
  await db.query(
    'UPDATE stamp_collection_settings SET collections_per_day=$2 WHERE merchant_id=$1',
    [ids.merchantA, (await awards()) + 1],
  );
  const sent = send({ branch: ids.branchA });
  const id = (await sent.reply).json().id as string;
  await act(cashier, id, 'accepted');
  await act(cashier, id, 'paid');
  const start = { balance: await balance(), kept: await kept() };
  // The page opened twice: both ask at the same moment, one stamp.
  const both = await Promise.all([stamp(id, sent.body.token), stamp(id, sent.body.token)]);
  assert.deepEqual(both.map((r) => r.json().outcome).sort(), ['awarded', 'not_eligible']);
  assert.equal(await balance(), start.balance + 1);
  const undone = await undo(cashier, id);
  assert.equal(undone.statusCode, 200, undone.body);
  assert.equal(undone.json().paid, false);
  assert.equal(undone.json().stamped, false);
  assert.equal(await balance(), start.balance);
  assert.equal(await kept(), start.kept);
  // Twice is the same as once.
  assert.equal((await undo(cashier, id)).statusCode, 200);
  assert.equal(await balance(), start.balance);
  assert.equal((await stamp(id, sent.body.token)).json().reason, 'not_paid');
  await act(cashier, id, 'paid');
  assert.equal((await stamp(id, sent.body.token)).json().outcome, 'awarded');
  assert.equal((await stamp(id, sent.body.token)).json().reason, 'already_stamped');
  assert.equal(await balance(), start.balance + 1);
  assert.equal(await kept(), start.kept + 1);
  // Handed over: final, as before.
  await act(cashier, id, 'completed');
  assert.equal(errorCode(await undo(cashier, id)), 'MENU_ORDER_PAYMENT_FINAL');
  await db.query(
    'UPDATE stamp_collection_settings SET collections_per_day=NULL WHERE merchant_id=$1',
    [ids.merchantA],
  );
});

test('a payment whose stamp completed a reward: undone while the reward waits, final once redeemed', async () => {
  const threshold = (
    await db.query(
      'SELECT v.threshold FROM memberships m JOIN program_versions v ON v.id=m.program_version_id WHERE m.id=$1',
      [membershipId],
    )
  ).rows[0].threshold as number;
  const paidOrder = async () => {
    const sent = send({ branch: ids.branchA });
    const id = (await sent.reply).json().id as string;
    await act(cashier, id, 'accepted');
    await act(cashier, id, 'paid');
    return { id, token: sent.body.token };
  };
  while ((await balance()) < threshold - 1) {
    const filler = await paidOrder();
    assert.equal((await stamp(filler.id, filler.token)).json().outcome, 'awarded');
  }
  const last = await paidOrder();
  assert.equal((await stamp(last.id, last.token)).json().rewardEarned, true);
  assert.equal(await balance(), 0);
  assert.equal((await undo(cashier, last.id)).statusCode, 200);
  assert.equal(await balance(), threshold - 1);
  await act(cashier, last.id, 'paid');
  assert.equal((await stamp(last.id, last.token)).json().rewardEarned, true);
  await db.query(
    "UPDATE reward_grants SET status='redeemed' WHERE membership_id=$1 AND status='available'",
    [membershipId],
  );
  const refused = await undo(cashier, last.id);
  assert.equal(refused.statusCode, 409, refused.body);
  assert.equal(errorCode(refused), 'MENU_ORDER_STAMP_USED');
  const open = (await list(cashier)).orders.find((o) => o.id === last.id)!;
  assert.equal(open.paid, true, 'a refused undo changes nothing');
});

test('a customer who signs up after ordering gets that order’s stamp once it is paid', async () => {
  const sent = send({ branch: ids.branchA });
  const id = (await sent.reply).json().id as string;
  await act(cashier, id, 'accepted');
  const fresh = await login(app, 'order-late-' + randomUUID() + '@nuqta.test');
  const joined = await app.inject({
    method: 'POST',
    url: '/api/v1/me/memberships',
    headers: { ...fresh, ...key() },
    payload: {
      merchantId: ids.merchantA,
      programId: '40000000-0000-4000-8000-000000000001',
      programVersionId: '50000000-0000-4000-8000-000000000001',
      alias: 'Signed up later',
      acceptedTerms: true,
      acceptedTermsHash: await enrollmentTerms(app, '40000000-0000-4000-8000-000000000001'),
      branchId: ids.branchA,
    },
  });
  const card = joined.json().membershipId as string;
  const ask = () =>
    app.inject({
      method: 'POST',
      url: '/api/v1/me/menu-orders/' + id + '/stamp',
      headers: { ...fresh, ...key() },
      payload: { code, token: sent.body.token, membershipId: card },
    });
  assert.equal((await ask()).json().reason, 'not_paid');
  await act(cashier, id, 'paid');
  assert.equal((await ask()).json().outcome, 'awarded');
  assert.equal((await ask()).json().reason, 'already_stamped');
  // The other side: the counter's stamps list shows it, with the order it came from.
  const feed = await app.inject({
    url: '/api/v1/merchants/' + ids.merchantA + '/auto-stamps?branchId=' + ids.branchA,
    headers: cashier,
  });
  const row = feed.json().stamps.find((s: { membershipId: string }) => s.membershipId === card);
  assert.equal(row?.source, 'order', feed.body.slice(0, 300));
  assert.ok(row.orderNumber > 0);
  assert.equal(row.revocableUntil, null, 'it goes with the order’s payment, not on its own');
});

test('the counter finds its own branch’s loyalty card code; another shop cannot', async () => {
  const cardCode = (headers: Headers) =>
    app.inject({
      url: '/api/v1/merchants/' + ids.merchantA + '/branches/' + ids.branchA + '/card-code',
      headers,
    });
  await db.query("UPDATE placements SET status='revoked' WHERE branch_id=$1", [ids.branchA]);
  assert.deepEqual((await cardCode(cashier)).json(), { placementId: null });
  const made = await app.inject({
    method: 'POST',
    url: '/api/v1/merchants/' + ids.merchantA + '/placements',
    headers: { ...owner, ...key() },
    payload: { branchId: ids.branchA, label: 'Counter', kind: 'stand' },
  });
  assert.equal(made.statusCode, 200, made.body);
  const { placementId } = (await cardCode(cashier)).json();
  assert.equal(placementId, made.json().placement.id);
  const qr = await app.inject({
    url: '/api/v1/merchants/' + ids.merchantA + '/placements/' + placementId + '/qr?preview=1',
    headers: cashier,
  });
  assert.equal(qr.statusCode, 200);
  assert.equal((await cardCode(stranger)).statusCode, 404);
});

test('an open order stays on the screen behind more than a hundred finished ones', async () => {
  const sent = send({ branch: ids.branchA });
  const openId = (await sent.reply).json().id as string;
  await db.query(
    `INSERT INTO menu_orders (id, merchant_id, branch_id, day, number, status, lines, item_count, total, visitor, token_hash, paid_at)
     SELECT gen_random_uuid(), $1, $2, current_date - 1, 1000 + n, 'completed', '[{"x":1}]'::jsonb, 1, 100, gen_random_uuid(), 'x', now()
     FROM generate_series(1, 101) n`,
    [ids.merchantA, ids.branchA],
  );
  const page = await list(cashier);
  assert.ok(
    page.orders.some((o) => o.id === openId),
    'the open order is still listed',
  );
  assert.equal(page.openCount, page.orders.length);
  assert.ok(page.finished.length <= 30, 'finished orders come a page at a time');
});

test('an order says whose it is: no table or name, no order', async () => {
  for (const label of [undefined, '', '   ']) {
    const r = await send({ label }).reply;
    assert.equal(r.statusCode, 422, r.body);
    assert.deepEqual(
      r.json().error.fields.map((f: { path: string }) => f.path),
      ['label'],
    );
  }
});
