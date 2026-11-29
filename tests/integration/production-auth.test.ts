import { createPasswordUser } from '../helpers.js';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import pg from 'pg';
import { readConfig } from '../../apps/api/src/config.js';
import { buildApp } from '../../apps/api/src/server.js';
import { opaqueToken, tokenHash } from '../../apps/api/src/crypto.js';

const c = readConfig(),
  db = new pg.Client({ connectionString: c.DATABASE_MIGRATOR_URL });
assert.match(new URL(c.DATABASE_MIGRATOR_URL!).pathname, /^\/nuqta_test_\d+$/);
const origin = 'https://production.nuqta.test';
const { app } = await buildApp({
  APP_ENV: 'production',
  STORAGE_ROOT: resolve(tmpdir(), 'nuqta-production-auth-fixture'),
  AUTH_PROVIDER: 'password',
  COOKIE_SECURE: 'true',
  PUBLIC_APP_ORIGIN: origin,
  MAIL_TRANSPORT: 'smtp',
  SMTP_HOST: 'localhost',
  SMTP_PORT: 587,
  SMTP_USER: 'production-fixture',
  SMTP_PASS: 'no-real-provider',
  SMTP_FROM: 'fixture@nuqta.test',
  LOG_LEVEL: 'silent',
});
const password = 'A production test phrase 2026!';
type Response = Awaited<ReturnType<typeof app.inject>>;
const headers = (r: Response) => ({
  origin,
  cookie: r.cookies.map((cookie) => cookie.name + '=' + cookie.value).join('; '),
  'x-csrf-token': r.json().csrfToken as string,
});
let address = 1;
async function register(role = 'owner') {
  const email = 'prod-' + randomUUID() + '@nuqta.test',
    id = await createPasswordUser(db, email, password, role);
  const r = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    remoteAddress: '192.0.2.' + address++,
    headers: { origin },
    payload: { email, password },
  });
  assert.equal(r.statusCode, 200, r.body);
  return { email, id, first: r, headers: headers(r) };
}
const login = (email: string) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    remoteAddress: '198.51.100.' + address++,
    headers: { origin },
    payload: { email, password },
  });
before(async () => {
  await db.connect();
  await app.ready();
});
after(async () => {
  await app.close();
  await db.end();
});

test('production team password login/change/reset use secure cookies and expose no local mail or managed exchange', async () => {
  const u = await register();
  assert.ok(
    u.first.cookies.every(
      (cookie) =>
        cookie.name.startsWith('__Host-') && cookie.secure && cookie.sameSite === 'Strict',
    ),
  );
  assert.ok(
    u.first.cookies
      .filter((cookie) => cookie.name.includes('session'))
      .every((cookie) => cookie.httpOnly),
  );
  const signed = await login(u.email);
  assert.equal(signed.statusCode, 200);
  assert.equal(
    (await app.inject({ url: '/api/v1/local/mail', remoteAddress: '127.0.0.1' })).statusCode,
    404,
  );
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/exchange',
        headers: { origin },
        payload: { accessToken: 'unused' },
      })
    ).statusCode,
    404,
  );
  const change = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/password/change',
    headers: u.headers,
    payload: { currentPassword: password, password: 'Changed production phrase 2026!' },
  });
  assert.equal(change.statusCode, 200, change.body);
  assert.equal(
    (await app.inject({ url: '/api/v1/session', headers: headers(signed) })).statusCode,
    401,
  );
  assert.equal(
    (await app.inject({ url: '/api/v1/session', headers: headers(change) })).statusCode,
    200,
  );
  const request = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/password/reset-request',
    headers: { origin },
    payload: { email: u.email },
  });
  assert.equal(request.statusCode, 202);
  // Delivery is L02; create an owned test token to verify production reset mechanics without real email.
  const token = opaqueToken();
  await db.query(
    "INSERT INTO password_reset_tokens(user_id,token_hash,credential_version,expires_at) SELECT id,$2,password_version,now()+interval '30 minutes' FROM users WHERE id=$1",
    [u.id, tokenHash(token)],
  );
  const reset = () =>
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/password/reset',
      headers: { origin },
      payload: { token, password },
    });
  assert.equal((await reset()).statusCode, 200);
  assert.equal((await reset()).statusCode, 410);
  assert.equal(
    (await app.inject({ url: '/api/v1/session', headers: headers(change) })).statusCode,
    401,
  );
  assert.equal((await login(u.email)).statusCode, 200);
});

test('platform roles sign in with email and password only, with no MFA step, in production', async () => {
  for (const role of ['platform_admin', 'platform_support']) {
    const u = await register(role),
      h = headers(await login(u.email));
    const session = (await app.inject({ url: '/api/v1/session', headers: h })).json();
    assert.equal(session.user.mfaRequired, false);
    const admins = await app.inject({ url: '/api/v1/platform/admins', headers: h });
    if (role === 'platform_admin') assert.equal(admins.statusCode, 200, admins.body);
    else assert.equal(admins.json().error.code, 'FORBIDDEN');
    if (role === 'platform_admin')
      for (const url of ['/api/v1/platform/provisioning-drafts', '/api/v1/platform/health'])
        assert.notEqual((await app.inject({ url, headers: h })).json().error?.code, 'MFA_REQUIRED');
  }
});

test('platform and staff password sessions last a year and cannot renew past it', async () => {
  for (const role of ['platform_admin', 'owner', 'cashier']) {
    const u = await register(role),
      signed = await login(u.email);
    assert.equal(signed.statusCode, 200);
    const row = (
      await db.query(
        'SELECT id,extract(epoch from(expires_at-created_at))::integer AS ttl FROM sessions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1',
        [u.id],
      )
    ).rows[0];
    assert.equal(row.ttl, 365 * 86400);
    await db.query(
      "UPDATE sessions SET created_at=now()-interval '366 days',expires_at=now()+interval '1 day' WHERE id=$1",
      [row.id],
    );
    assert.equal(
      (await app.inject({ url: '/api/v1/session', headers: headers(signed) })).statusCode,
      401,
    );
  }
});

test('distributed password failures reach the aggregate threshold without trusting a spoofed forwarding header', async () => {
  const u = await register();
  for (let i = 0; i < 20; i++) {
    const result = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      remoteAddress: '203.0.113.' + (i + 1),
      headers: { origin, 'x-forwarded-for': '192.0.2.254' },
      payload: { email: u.email, password: 'Incorrect password phrase' },
    });
    assert.equal(result.statusCode, 401);
  }
  const guard = (
    await db.query('SELECT failures,locked_until FROM password_login_guards WHERE email=$1', [
      u.email,
    ])
  ).rows[0];
  assert.equal(guard.failures, 20);
  assert.ok(guard.locked_until > new Date());
  const locked = await login(u.email);
  assert.equal(locked.statusCode, 429);
  assert.equal(locked.json().error.code, 'LOGIN_LOCKED');
  assert.equal(
    (
      await db.query(
        'SELECT count(*)::integer AS total FROM password_login_ip_guards WHERE email=$1',
        [u.email],
      )
    ).rows[0].total,
    21,
  );
});
