import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { readConfig } from '../../apps/api/src/config.js';
import { buildApp } from '../../apps/api/src/server.js';
import { seed, ids } from '../../db/seed.js';
import { enrollmentTerms, key, login } from '../helpers.js';

// 091: branches on the map tell which one a customer is at, a request rings the cashiers of that
// branch who are on shift, and Wallet cards carry the branches.
const c = readConfig(),
  db = new pg.Client({ connectionString: c.DATABASE_MIGRATOR_URL });
const lookups: URL[] = [];
const { app } = await buildApp(
  { APP_ENV: 'test', LOG_LEVEL: 'silent' },
  {
    mapsFetch: (async (url: URL) => {
      lookups.push(url);
      return Response.json({ display_name: '26 يوليو، الزمالك، القاهرة' });
    }) as unknown as typeof fetch,
  },
);
const merchantUrl = '/api/v1/merchants/' + ids.merchantA,
  program = '40000000-0000-4000-8000-000000000001',
  zamalek = { latitude: 30.0626, longitude: 31.2197 },
  maadi = { latitude: 29.9602, longitude: 31.2569 },
  at = (place: { latitude: number; longitude: number }, accuracy = 20) => ({ ...place, accuracy }),
  staff2 = randomUUID();
type Headers = Awaited<ReturnType<typeof login>>;
let owner: Headers, cashier: Headers, second: Headers, terms: string;

const post = (url: string, as: Headers, payload: object, method: 'POST' | 'PUT' = 'POST') =>
  app.inject({ method, url, headers: { ...as, ...key() }, payload });
const area = (branch: string, body: object, as = owner) =>
  post(
    merchantUrl + '/branches/' + branch + '/area',
    as,
    { latitude: null, longitude: null, radius: 75, nearbyAlert: true, ...body },
    'PUT',
  );
const shifts = (staff: string, list: object[], as = owner) =>
  post(merchantUrl + '/staff/' + staff + '/shifts', as, { shifts: list }, 'PUT');
async function customer() {
  const headers = await login(app, 'area-' + randomUUID() + '@nuqta.test');
  const r = await post('/api/v1/me/memberships', headers, {
    merchantId: ids.merchantA,
    programId: program,
    programVersionId: '50000000-0000-4000-8000-000000000001',
    alias: 'Mona Ahmed',
    acceptedTerms: true,
    acceptedTermsHash: terms,
    branchId: ids.branchA,
  });
  assert.equal(r.statusCode, 200, r.body);
  return { headers, membership: r.json().membershipId as string };
}
type Customer = Awaited<ReturnType<typeof customer>>;
const ask = (who: Customer, branchId: string) =>
  post('/api/v1/me/stamp-requests', who.headers, {
    membershipId: who.membership,
    branchId,
  });
const code = (r: { json: () => { error?: { code: string } } }) => r.json().error?.code;
/** Whose phones a stamp request would ring, by staff account. */
const rung = async (request: string) =>
  (
    await db.query(
      `SELECT DISTINCT s.id FROM push_targets_for_scan('request',$1) t
       JOIN push_subscriptions p ON p.id=t.sub_id JOIN staff_memberships s ON s.user_id=p.user_id AND s.merchant_id=$2`,
      [request, ids.merchantA],
    )
  ).rows.map((r) => r.id as string);
/** A shift around now (or `hours` away from it), in the shop's own time zone. */
async function around(branchId: string, hours = 0) {
  const row = (
    await db.query(
      `SELECT extract(dow FROM t)::int AS day,to_char(t,'HH24:MI') AS starts,to_char(t+interval '2 hours','HH24:MI') AS ends
       FROM (SELECT (clock_timestamp() AT TIME ZONE timezone)+make_interval(hours=>$2)-interval '1 hour' AS t FROM merchants WHERE id=$1) x`,
      [ids.merchantA, hours],
    )
  ).rows[0];
  return { branchId, days: [row.day], startsAt: row.starts, endsAt: row.ends };
}

before(async () => {
  await db.connect();
  await seed(db);
  await app.ready();
  owner = await login(app, 'owner@bunn.test');
  cashier = await login(app, 'cashier@bunn.test');
  second = await login(app, 'cashier2-' + staff2 + '@bunn.test');
  terms = await enrollmentTerms(app, program);
  // A second cashier whose account may open both branches, as many shops set theirs up.
  await db.query(
    "INSERT INTO staff_memberships(id,merchant_id,user_id,email,name,role) SELECT $1,$2,id,email,'Second cashier','cashier' FROM users WHERE email=$3",
    [staff2, ids.merchantA, 'cashier2-' + staff2 + '@bunn.test'],
  );
  for (const branch of [ids.branchA, ids.branchA2])
    await db.query(
      'INSERT INTO staff_branch_grants(merchant_id,staff_id,branch_id) VALUES($1,$2,$3)',
      [ids.merchantA, staff2, branch],
    );
  await db.query('UPDATE branches SET latitude=NULL,longitude=NULL WHERE merchant_id=$1', [
    ids.merchantA,
  ]);
  for (const user of [ids.cashier, null])
    await db.query(
      `INSERT INTO push_subscriptions(user_id,session_id,endpoint,p256dh,auth,language)
       SELECT u.id,(SELECT id FROM sessions WHERE user_id=u.id AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1),$2,$3,$4,'ar'
       FROM users u WHERE u.id=coalesce($1,(SELECT user_id FROM staff_memberships WHERE id=$5))`,
      [
        user,
        'https://fcm.googleapis.com/fcm/send/' + randomUUID(),
        'B'.padEnd(87, 'A'),
        'A'.repeat(22),
        staff2,
      ],
    );
});
after(async () => {
  await db.query('DELETE FROM staff_shifts WHERE merchant_id=$1', [ids.merchantA]);
  await db.query("UPDATE staff_memberships SET status='disabled' WHERE id=$1", [staff2]);
  await db.query('UPDATE branches SET latitude=NULL,longitude=NULL WHERE merchant_id=$1', [
    ids.merchantA,
  ]);
  await app.close();
  await db.end();
});

test('the owner puts a branch on the map; a cashier or another shop cannot', async () => {
  assert.equal((await area(ids.branchA, zamalek)).statusCode, 200);
  assert.equal((await area(ids.branchA2, { ...maadi, radius: 100 })).statusCode, 200);
  assert.equal((await area(ids.branchA, zamalek, cashier)).statusCode, 403);
  assert.equal((await area(ids.branchB, zamalek)).statusCode, 404);
  assert.equal((await area(ids.branchA, { latitude: 30 })).statusCode, 422);
  const rows = (await app.inject({ url: merchantUrl + '/branches', headers: owner })).json()
    .branches as { id: string; latitude: number; geofence_radius_m: number }[];
  assert.equal(rows.find((b) => b.id === ids.branchA2)!.geofence_radius_m, 100);
});

test('the owner sees the street under the pin, one lookup a second at most', async () => {
  const look = (as = owner) =>
    post(merchantUrl + '/maps/address', as, { ...zamalek, language: 'ar' });
  assert.equal((await look(cashier)).statusCode, 403);
  assert.equal((await look()).json().address, '26 يوليو، الزمالك، القاهرة');
  assert.equal((await look()).json().address, null);
  assert.equal(lookups.length, 1);
  assert.equal(lookups[0]!.searchParams.get('lat'), '30.062600');
});

test('a new branch can start on the map or get its place later, and keeps an old address', async () => {
  const create = (body: object) => post(merchantUrl + '/branches', owner, body);
  // The shop's plan has three branches: the others make room for the ones made here.
  const others = (
    await db.query(
      "UPDATE branches SET status='disabled' WHERE merchant_id=$1 AND status='active' AND id<>$2 RETURNING id",
      [ids.merchantA, ids.branchA],
    )
  ).rows.map((row) => row.id as string);
  const placed = await create({ name: 'On the map', location: zamalek });
  assert.equal(placed.statusCode, 200, placed.body);
  const later = await create({ name: 'Place later' });
  assert.equal(later.statusCode, 200, later.body);
  assert.equal((await create({ name: 'Half', location: { latitude: 30 } })).statusCode, 422);
  const id = placed.json().branch.id as string;
  const row = async (branch: string) =>
    (
      await db.query('SELECT latitude,longitude,address,revision FROM branches WHERE id=$1', [
        branch,
      ])
    ).rows[0];
  const { latitude, longitude } = await row(id);
  assert.deepEqual({ latitude, longitude }, zamalek);
  assert.equal((await row(later.json().branch.id)).latitude, null);
  await db.query("UPDATE branches SET address='Old street' WHERE id=$1", [id]);
  const renamed = await app.inject({
    method: 'PATCH',
    url: merchantUrl + '/branches/' + id,
    headers: { ...owner, ...key(), 'if-match': String((await row(id)).revision) },
    payload: { name: 'Renamed', status: 'active', reason: 'New name' },
  });
  assert.equal(renamed.statusCode, 200, renamed.body);
  assert.equal((await row(id)).address, 'Old street');
  await db.query("UPDATE branches SET status='disabled' WHERE id=ANY($1)", [
    [id, later.json().branch.id],
  ]);
  await db.query("UPDATE branches SET status='active' WHERE id=ANY($1)", [others]);
});

test('a request is taken wherever the customer is: the cashier decides', async () => {
  const asked = await ask(await customer(), ids.branchA);
  assert.equal(asked.statusCode, 200, asked.body);
});

test('a request goes to the closest branch, however far the customer is', async () => {
  // Integration files share one shop: branches other files added are not part of this map.
  const others = (
    await db.query(
      "UPDATE branches SET status='disabled' WHERE merchant_id=$1 AND status='active' AND id<>ALL($2) RETURNING id",
      [ids.merchantA, [ids.branchA, ids.branchA2]],
    )
  ).rows.map((row) => row.id as string);
  const who = await customer(),
    here = (location: object) =>
      post('/api/v1/me/memberships/' + who.membership + '/nearest-branch', who.headers, {
        location,
      });
  assert.deepEqual((await here(at(maadi))).json(), { branchId: ids.branchA2, sure: true });
  // Heliopolis: outside both, closer to Zamalek. Alexandria, with a poor reading: the same.
  for (const far of [
    at({ latitude: 30.09, longitude: 31.32 }),
    at({ latitude: 31.2, longitude: 29.92 }, 3000),
  ])
    assert.deepEqual((await here(far)).json(), { branchId: ids.branchA, sure: true });
  // One branch missing from the map: certain inside the other, only a suggestion away from it.
  await area(ids.branchA2, {});
  assert.deepEqual((await here(at(zamalek))).json(), { branchId: ids.branchA, sure: true });
  assert.deepEqual((await here(at(maadi))).json(), { branchId: ids.branchA, sure: false });
  await area(ids.branchA2, { ...maadi, radius: 100 });
  await db.query("UPDATE branches SET status='active' WHERE id=ANY($1)", [others]);
  const other = await customer();
  assert.equal(
    (
      await post('/api/v1/me/memberships/' + who.membership + '/nearest-branch', other.headers, {
        location: at(maadi),
      })
    ).statusCode,
    404,
  );
  const shop = (await app.inject({ url: '/api/v1/public/merchants/bunn' })).json();
  assert.deepEqual(Object.keys(shop.branches[0]).sort(), ['address', 'id', 'located', 'name']);
});

test('a request rings its own branch, and only the cashiers on shift there', async () => {
  const first = (await ask(await customer(), ids.branchA)).json().id,
    other = (await ask(await customer(), ids.branchA2)).json().id;
  // No shifts yet: everyone whose account opens the branch, and nobody from elsewhere.
  assert.deepEqual((await rung(first)).sort(), [ids.staffCashier, staff2].sort());
  assert.deepEqual(await rung(other), [staff2]);
  // On shift in Maadi now: Zamalek's requests stop reaching this cashier.
  const saved = await shifts(staff2, [await around(ids.branchA2)]);
  assert.equal(saved.statusCode, 200, saved.body);
  assert.deepEqual(await rung(first), [ids.staffCashier]);
  assert.deepEqual(await rung(other), [staff2]);
  const queue = (branch: string) =>
    app.inject({ url: merchantUrl + '/stamp-requests?branchId=' + branch, headers: second });
  assert.equal(code(await queue(ids.branchA)), 'OFF_SHIFT');
  assert.equal((await queue(ids.branchA2)).statusCode, 200);
  const mine = (await app.inject({ url: merchantUrl + '/my-shift', headers: second })).json();
  assert.equal(mine.restricted, true);
  assert.equal(mine.current[0].branchId, ids.branchA2);
  // The shift is over: no ringing and no approving, until the next one.
  await shifts(staff2, [await around(ids.branchA2, 6)]);
  assert.deepEqual(await rung(other), []);
  const decision = await post(merchantUrl + '/stamp-requests/' + other + '/decision', second, {
    approve: true,
    receipt: 'SHIFT-1',
    quantity: 1,
  });
  assert.equal(code(decision), 'OFF_SHIFT');
  const later = (await app.inject({ url: merchantUrl + '/my-shift', headers: second })).json();
  assert.deepEqual([later.current, later.next.branchId], [[], ids.branchA2]);
  // Shifts cleared: any time again.
  await shifts(staff2, []);
  assert.deepEqual(await rung(other), [staff2]);
});

test('a shift past midnight covers the early hours of the next day', async () => {
  const now = (
    await db.query(
      "SELECT extract(dow FROM t-interval '1 day')::int AS yesterday,to_char(t+interval '1 hour','HH24:MI') AS soon,extract(hour FROM t)::int AS hour FROM (SELECT clock_timestamp() AT TIME ZONE timezone AS t FROM merchants WHERE id=$1) x",
      [ids.merchantA],
    )
  ).rows[0];
  // 23:59 yesterday until an hour from now. In the last hour of a day that range would wrap again.
  if (now.hour < 22) {
    await shifts(staff2, [
      { branchId: ids.branchA2, days: [now.yesterday], startsAt: '23:59', endsAt: now.soon },
    ]);
    const mine = (await app.inject({ url: merchantUrl + '/my-shift', headers: second })).json();
    assert.equal(mine.current.length, 1);
  }
  await shifts(staff2, []);
});

test('only the owner sets shifts, for cashiers, at branches they work in', async () => {
  const shift = await around(ids.branchA);
  assert.equal((await shifts(ids.staffCashier, [shift], cashier)).statusCode, 403);
  assert.equal(code(await shifts(ids.staffA, [shift])), 'SHIFTS_CASHIER_ONLY');
  assert.equal(
    code(await shifts(ids.staffCashier, [{ ...shift, branchId: ids.branchA2 }])),
    'BRANCH_UNAUTHORIZED',
  );
  assert.equal(
    (await shifts(ids.staffCashier, [{ ...shift, endsAt: shift.startsAt }])).statusCode,
    422,
  );
});

test('a reward is asked for at one branch, never at every branch', async () => {
  const who = await customer();
  // Five approved stamps fill the card.
  for (let i = 0; i < 5; i++) {
    const r = (await ask(who, ids.branchA)).json();
    const done = await post(merchantUrl + '/stamp-requests/' + r.id + '/decision', cashier, {
      approve: true,
      receipt: 'AREA-' + randomUUID().slice(0, 8),
      quantity: 1,
    });
    assert.equal(done.statusCode, 200, done.body);
  }
  const [ready] = (
    await app.inject({
      url: '/api/v1/me/memberships/' + who.membership + '/rewards',
      headers: who.headers,
    })
  ).json().rewards;
  const redeem = (body: object) =>
    post('/api/v1/me/rewards/' + ready.id + '/redeem-requests', who.headers, body);
  assert.equal(code(await redeem({})), 'REWARD_BRANCH_REQUIRED');
  const asked = await redeem({ branchId: ids.branchA2 });
  assert.equal(asked.statusCode, 200, asked.body);
  // Zamalek's cashier neither sees it nor can answer it.
  const list = (
    await app.inject({
      url: merchantUrl + '/redeem-requests?branchId=' + ids.branchA,
      headers: cashier,
    })
  ).json().requests as { id: string }[];
  assert.ok(!list.some((r) => r.id === asked.json().id));
  const answer = await post(
    merchantUrl + '/redeem-requests/' + asked.json().id + '/decision',
    cashier,
    { approve: true, branchId: ids.branchA },
  );
  assert.equal(code(answer), 'REWARD_BRANCH_UNAUTHORIZED');
});

test('saved Wallet cards carry the branches on the map, unless the owner says not to', async () => {
  const who = await customer(),
    places = async () =>
      (await db.query('SELECT wallet_card_json($1) AS card', [who.membership])).rows[0].card
        .places as { name: string }[] | undefined;
  assert.equal((await places())!.length, 2);
  await area(ids.branchA, { ...zamalek, nearbyAlert: false });
  assert.equal((await places())!.length, 1);
  await area(ids.branchA, {});
  await area(ids.branchA2, {});
  assert.equal(await places(), undefined);
});
