import { createPasswordUser } from '../helpers.js';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { readConfig } from '../../apps/api/src/config.js';
import { buildApp } from '../../apps/api/src/server.js';
import { runAuthMail } from '../../apps/worker/src/auth-mail.js';
const c = readConfig(),
  db = new pg.Client({ connectionString: c.DATABASE_MIGRATOR_URL }),
  runtime = new pg.Client({ connectionString: c.DATABASE_URL }),
  worker = new pg.Pool({ connectionString: c.WORKER_DATABASE_URL }),
  { app } = await buildApp({ APP_ENV: 'development', LOG_LEVEL: 'silent' });
const password = 'A memorable local password 2026!';
const origin = { origin: c.PUBLIC_APP_ORIGIN };
type Headers = { cookie: string; origin: string; 'x-csrf-token': string };
before(async () => {
  await db.connect();
  await runtime.connect();
  await app.ready();
});
after(async () => {
  await app.close();
  await db.end();
  await runtime.end();
  await worker.end();
});
const headers = (r: {
  cookies: { name: string; value: string }[];
  json: () => { csrfToken: string };
}): Headers => ({
  ...origin,
  cookie: r.cookies.map((x) => x.name + '=' + x.value).join('; '),
  'x-csrf-token': r.json().csrfToken,
});
async function register(addStaff = true) {
  const email = 'pw-' + randomUUID() + '@nuqta.test';
  await createPasswordUser(db, email, password, addStaff ? 'owner' : 'none');
  const r = addStaff
    ? await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: origin,
        payload: { email, password },
      })
    : null;
  if (r) assert.equal(r.statusCode, 200, r.body);
  return { email, headers: r ? headers(r) : { ...origin, cookie: '', 'x-csrf-token': '' } };
}
const addresses = new Map<string, string>();
const login = (email: string, pw = password) => {
  if (!addresses.has(email)) addresses.set(email, '127.0.0.' + (10 + addresses.size));
  return app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: origin,
    remoteAddress: addresses.get(email)!,
    payload: { email, password: pw },
  });
};

test('platform admin, owner and cashier use passwords; customers require a device and grants stay distinct', async () => {
  const mid = (
    await db.query(
      "INSERT INTO merchants(name,slug) VALUES('Password role fixture',$1) RETURNING id",
      ['pw-' + randomUUID()],
    )
  ).rows[0].id;
  const branch = (
    await db.query(
      "INSERT INTO branches(merchant_id,name) VALUES($1,'Password branch') RETURNING id",
      [mid],
    )
  ).rows[0].id;
  for (const role of ['platform_admin', 'owner', 'cashier', 'customer']) {
    const actor = await register(false),
      id = (await db.query('SELECT id FROM users WHERE email=$1', [actor.email])).rows[0].id;
    if (role === 'platform_admin')
      await db.query("UPDATE users SET global_role='platform_admin' WHERE id=$1", [id]);
    if (role === 'owner' || role === 'cashier') {
      const staff = (
        await db.query(
          'INSERT INTO staff_memberships(merchant_id,user_id,email,name,role) VALUES($1,$2,$3,$4,$4) RETURNING id',
          [mid, id, actor.email, role],
        )
      ).rows[0].id;
      await db.query(
        'INSERT INTO staff_branch_grants(merchant_id,staff_id,branch_id) VALUES($1,$2,$3)',
        [mid, staff, branch],
      );
    }
    const signed = await login(actor.email);
    if (role === 'customer') {
      assert.equal(signed.statusCode, 410);
      assert.equal(signed.json().error.code, 'CUSTOMER_DEVICE_REQUIRED');
      continue;
    }
    assert.equal(signed.statusCode, 200);
    const h = headers(signed);
    const session = (await app.inject({ url: '/api/v1/session', headers: h })).json();
    assert.equal(session.user.mfaRequired, false);
    assert.equal(session.user.mfaVerified, false);
    assert.equal(session.grants.length, role === 'owner' || role === 'cashier' ? 1 : 0);
    const platform = await app.inject({ url: '/api/v1/platform/provisioning-drafts', headers: h });
    assert.equal(platform.statusCode, role === 'platform_admin' ? 200 : 403);
    const company = await app.inject({ url: '/api/v1/merchants/' + mid, headers: h });
    assert.equal(
      company.statusCode,
      role === 'cashier' ? 403 : ['platform_admin', 'owner'].includes(role) ? 200 : 404,
    );
  }
});
test('signup cannot set roles or take over an existing account; password users cannot fall back to email codes', async () => {
  const actor = await register();
  const bad = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    headers: origin,
    payload: { email: 'role-' + randomUUID() + '@nuqta.test', password, role: 'platform_admin' },
  });
  assert.equal(bad.statusCode, 403);
  const again = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    headers: origin,
    payload: { email: actor.email, password: 'Different long password' },
  });
  assert.equal(again.statusCode, 403);
  assert.equal((await login(actor.email)).statusCode, 200);
  const otp = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/challenges',
    headers: origin,
    payload: { email: actor.email },
  });
  assert.equal(otp.statusCode, 410);
  await assert.rejects(
    runtime.query('SELECT password_hash FROM users LIMIT 1'),
    (e: { code: string }) => e.code === '42501',
  );
});
test('failed passwords lock their email/IP pair without locking the legitimate user on a different IP', async () => {
  const actor = await register();
  // Five wrong guesses lock the pair; after that the answer says "locked", not "wrong".
  for (let i = 0; i < 10; i++) {
    const r = await login(actor.email, 'wrong password');
    assert.equal(r.statusCode, i < 5 ? 401 : 429);
    assert.equal(r.json().error.code, i < 5 ? 'INVALID_CREDENTIALS' : 'LOGIN_LOCKED');
  }
  const pair = (
    await db.query('SELECT failures,locked_until FROM password_login_ip_guards WHERE email=$1', [
      actor.email,
    ])
  ).rows[0];
  assert.equal(pair.failures, 5);
  assert.ok(pair.locked_until > new Date());
  assert.equal(
    (await db.query('SELECT locked_until FROM password_login_guards WHERE email=$1', [actor.email]))
      .rows[0].locked_until,
    null,
  );
  const legitimate = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: origin,
    remoteAddress: '192.0.2.55',
    payload: { email: actor.email, password },
  });
  assert.equal(legitimate.statusCode, 200);
  const unknown = await login('unknown-' + randomUUID() + '@nuqta.test');
  assert.equal(unknown.json().error.code, 'INVALID_CREDENTIALS');
});
test('password changes require the current password and CSRF, revoke other sessions and retain the changing session', async () => {
  const actor = await register(),
    other = await login(actor.email),
    newPassword = 'A different memorable password!';
  const endpoint = '/api/v1/auth/password/change';
  const csrf = await app.inject({
    method: 'POST',
    url: endpoint,
    headers: { ...actor.headers, 'x-csrf-token': 'wrong' },
    payload: { currentPassword: password, password: newPassword },
  });
  assert.equal(csrf.statusCode, 403);
  const wrong = await app.inject({
    method: 'POST',
    url: endpoint,
    headers: actor.headers,
    payload: { currentPassword: 'wrong', password: newPassword },
  });
  assert.equal(wrong.statusCode, 401);
  assert.equal(
    (await app.inject({ url: '/api/v1/session', headers: actor.headers })).statusCode,
    200,
  );
  const changed = await app.inject({
    method: 'POST',
    url: endpoint,
    headers: actor.headers,
    payload: { currentPassword: password, password: newPassword },
  });
  assert.equal(changed.statusCode, 200, changed.body);
  assert.equal(
    (await app.inject({ url: '/api/v1/session', headers: headers(other) })).statusCode,
    401,
  );
  assert.equal(
    (await app.inject({ url: '/api/v1/session', headers: headers(changed) })).statusCode,
    200,
  );
  assert.equal((await login(actor.email)).statusCode, 401);
  assert.equal((await login(actor.email, newPassword)).statusCode, 200);
});
test('password recovery is generic, single-use and version-fenced, and revokes previous sessions', async () => {
  const actor = await register();
  const request = async (email: string) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/password/reset-request',
      headers: origin,
      payload: { email },
    });
  assert.deepEqual(
    (await request(actor.email)).json(),
    (await request('missing-' + randomUUID() + '@nuqta.test')).json(),
  );
  for (let i = 0; i < 100 && (await runAuthMail(worker, c)); i++) {
    /* Drain durable local mail. */
  }
  const mail = (await app.inject({ url: '/api/v1/local/mail', remoteAddress: '127.0.0.1' }))
    .json()
    .messages.find((m: { to: string; link?: string }) => m.to === actor.email && m.link);
  assert.ok(mail);
  const token = new URL(mail.link).pathname.split('/').at(-1),
    next = 'A recovered password for Nuqta!';
  const resets = await Promise.all(
    [0, 1].map(() =>
      app.inject({
        method: 'POST',
        url: '/api/v1/auth/password/reset',
        headers: origin,
        payload: { token, password: next },
      }),
    ),
  );
  assert.equal(resets.filter((r) => r.statusCode === 200).length, 1);
  assert.equal(resets.filter((r) => r.statusCode === 410).length, 1);
  // Only a self-service shop owner is signed in by the link; staff sign in again themselves.
  const accepted = resets.find((r) => r.statusCode === 200)!.json();
  assert.equal(accepted.onboarding, false);
  assert.equal(accepted.csrfToken, undefined);
  assert.equal(
    (await app.inject({ url: '/api/v1/session', headers: actor.headers })).statusCode,
    401,
  );
  assert.equal((await login(actor.email, next)).statusCode, 200);
  const hash = (await db.query('SELECT password_hash FROM users WHERE email=$1', [actor.email]))
    .rows[0].password_hash;
  assert.ok(hash.startsWith('scrypt$'));
  assert.ok(!hash.includes(next));
});

const loginFrom = (email: string, address: string, pw = password) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: origin,
    remoteAddress: address,
    payload: { email, password: pw },
  });
test('an account-wide lock from distributed failures does not lock out an address that signed in before', async () => {
  const email = 'pw-known-' + randomUUID() + '@nuqta.test';
  await createPasswordUser(db, email, password, 'owner');
  // The owner's usual address signs in once, then an attacker spreads 20 failures.
  assert.equal((await loginFrom(email, '198.51.100.7')).statusCode, 200);
  for (let i = 0; i < 20; i++)
    assert.equal((await loginFrom(email, '203.0.113.' + (100 + i), 'wrong guess')).statusCode, 401);
  const guard = (
    await db.query('SELECT locked_until FROM password_login_guards WHERE email=$1', [email])
  ).rows[0];
  assert.ok(guard.locked_until > new Date());
  // Known address: still allowed with the right password.
  assert.equal((await loginFrom(email, '198.51.100.7')).statusCode, 200);
  // Unknown address: the aggregate lock still applies, even with the right password, and says
  // it is a lock rather than a wrong password.
  const lockedOut = await loginFrom(email, '198.51.100.8');
  assert.equal(lockedOut.statusCode, 429);
  assert.equal(lockedOut.json().error.code, 'LOGIN_LOCKED');
  // The known address keeps its own per-address lock.
  for (let i = 0; i < 5; i++)
    assert.equal((await loginFrom(email, '198.51.100.7', 'wrong guess')).statusCode, 401);
  assert.equal((await loginFrom(email, '198.51.100.7')).statusCode, 429);
});
test('a password pasted with a stray space or line break at either end still signs in', async () => {
  const email = 'pw-trim-' + randomUUID() + '@nuqta.test';
  await createPasswordUser(db, email, password, 'owner');
  assert.equal((await loginFrom(email, '198.51.100.20', ' ' + password + '\n')).statusCode, 200);
  assert.equal((await loginFrom(email, '198.51.100.21', password + 'x')).statusCode, 401);
});
test('password hashing never holds an auth-pool transaction open', async () => {
  const email = 'pw-pool-' + randomUUID() + '@nuqta.test';
  await createPasswordUser(db, email, password, 'owner');
  let held = 0,
    running = true;
  // Any auth connection idle inside a transaction for 40 ms+ means work (hashing) happened
  // between queries while the connection and its row locks were held.
  const watch = (async () => {
    while (running) {
      const row = (
        await db.query(
          "SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename='nuqta_auth' AND datname=current_database() AND state='idle in transaction' AND clock_timestamp()-state_change>interval '40 milliseconds'",
        )
      ).rows[0];
      held = Math.max(held, row.n);
    }
  })();
  try {
    const results = await Promise.all(
      Array.from({ length: 3 }, (_, i) =>
        loginFrom(email, '192.0.2.' + (200 + i), i === 0 ? password : 'wrong guess'),
      ),
    );
    assert.deepEqual(
      results.map((r) => r.statusCode),
      [200, 401, 401],
    );
    const session = headers(results[0]!);
    const changed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password/change',
      headers: session,
      payload: { currentPassword: password, password: 'Another memorable phrase 2026!' },
    });
    assert.equal(changed.statusCode, 200, changed.body);
  } finally {
    running = false;
    await watch;
  }
  assert.equal(held, 0);
});

test('signing in on /login works while another session is still open; other routes keep CSRF', async () => {
  const first = await register();
  // What /login sends: the old session cookie, no portal and no CSRF token.
  const again = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: first.headers.origin, cookie: first.headers.cookie },
    remoteAddress: '127.0.0.250',
    payload: { email: first.email, password },
  });
  assert.equal(again.statusCode, 200, again.body);
  const wrong = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: first.headers.origin, cookie: first.headers.cookie },
    remoteAddress: '127.0.0.251',
    payload: { email: first.email, password: 'not the password at all 2026!' },
  });
  assert.equal(wrong.statusCode, 401, wrong.body);
  assert.equal(wrong.json().error.code, 'INVALID_CREDENTIALS');
  const other = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/logout',
    headers: { origin: first.headers.origin, cookie: first.headers.cookie },
  });
  assert.equal(other.statusCode, 403, other.body);
  assert.equal(other.json().error.code, 'CSRF_REJECTED');
});
