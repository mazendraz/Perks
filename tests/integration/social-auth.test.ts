import assert from 'node:assert/strict';
import { createVerify, generateKeyPairSync, randomInt, randomUUID, sign } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { readConfig } from '../../apps/api/src/config.js';
import { buildApp } from '../../apps/api/src/server.js';
import { seed } from '../../db/seed.js';

// Google and Apple sign-in for shop owners, against stand-ins that sign real tokens.
const base = readConfig();
const origin = base.PUBLIC_APP_ORIGIN;
const db = new pg.Client({ connectionString: base.DATABASE_MIGRATOR_URL });
const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });
const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const keyFile = join(mkdtempSync(join(tmpdir(), 'perks-apple-')), 'key.p8');
writeFileSync(keyFile, ec.privateKey.export({ type: 'pkcs8', format: 'pem' }));

type Claims = Record<string, unknown>;
// What the provider will answer for a code, and what it was asked with.
const codes = new Map<string, { claims: Claims; key?: typeof rsa }>();
const asked: URLSearchParams[] = [];
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const socialFetch = (async (url: string, init?: { body?: string }) => {
  if (/certs|auth\/keys/.test(url))
    return Response.json({ keys: [{ ...rsa.publicKey.export({ format: 'jwk' }), kid: 'k1' }] });
  const form = new URLSearchParams(init?.body);
  asked.push(form);
  const answer = codes.get(form.get('code') ?? '');
  if (!answer) return new Response('{}', { status: 400 });
  codes.delete(form.get('code')!);
  const body = encode({ alg: 'RS256', kid: 'k1' }) + '.' + encode(answer.claims);
  const signature = sign('RSA-SHA256', Buffer.from(body), (answer.key ?? rsa).privateKey);
  return Response.json({ id_token: body + '.' + signature.toString('base64url') });
}) as unknown as typeof fetch;
const { app } = await buildApp(
  {
    APP_ENV: 'test',
    LOG_LEVEL: 'silent',
    ONBOARDING_INSTAPAY_ADDRESS: 'perks-test@instapay',
    GOOGLE_SIGNIN_CLIENT_ID: 'google-client',
    GOOGLE_SIGNIN_CLIENT_SECRET: 'google-secret',
    APPLE_SIGNIN_SERVICE_ID: 'systems.perks.web',
    APPLE_SIGNIN_KEY_ID: 'KEY1234567',
    APPLE_SIGNIN_KEY_FILE: keyFile,
    APPLE_TEAM_ID: 'TEAM123456',
  },
  { socialFetch },
);
before(async () => {
  await db.connect();
  await seed(db);
  await app.ready();
});
after(async () => {
  await app.close();
  await db.end();
});

type Reply = Awaited<ReturnType<typeof app.inject>>;
const password = 'Social-owner-password-12';
const phone = () => '010' + String(randomInt(10_000_000, 99_999_999));
const mail = () => 'owner-' + randomUUID().slice(0, 8) + '@example.test';
const address = () => '10.' + [0, 0, 0].map(() => randomInt(1, 254)).join('.');
/** One browser: keeps its cookies between requests, like the real one. */
function browser() {
  const jar = new Map<string, string>();
  let csrf = '';
  const send = async (method: 'GET' | 'POST' | 'DELETE', url: string, body?: object) => {
    const reply = await app.inject({
      method,
      url,
      remoteAddress: address(),
      headers: {
        origin,
        cookie: [...jar].map(([k, v]) => k + '=' + v).join('; '),
        ...(csrf ? { 'x-csrf-token': csrf } : {}),
        'idempotency-key': randomUUID(),
      },
      ...(body ? { payload: body } : {}),
    });
    keep(reply);
    return reply;
  };
  const keep = (reply: Reply) => {
    for (const cookie of reply.cookies) {
      if (cookie.value) jar.set(cookie.name, cookie.value);
      else jar.delete(cookie.name);
    }
    if (reply.cookies.some((c) => c.name === 'nq_csrf')) csrf = jar.get('nq_csrf') ?? '';
  };
  /** Presses the button, "signs in" at the provider and comes back. */
  const visit = async (
    provider: 'google' | 'apple',
    person: Claims,
    {
      from,
      tamper,
      key,
      user,
    }: { from?: string; tamper?: Claims; key?: typeof rsa; user?: string } = {},
  ) => {
    const asking = new URL(
      from ??
        (await send('GET', `/api/v1/auth/social/${provider}/start?lang=ar`)).headers.location!,
    );
    const code = randomUUID();
    codes.set(code, {
      claims: {
        iss: provider === 'google' ? 'https://accounts.google.com' : 'https://appleid.apple.com',
        aud: asking.searchParams.get('client_id'),
        exp: Math.floor(Date.now() / 1000) + 600,
        nonce: asking.searchParams.get('nonce'),
        ...person,
        ...tamper,
      },
      ...(key ? { key } : {}),
    });
    const answer = { code, state: asking.searchParams.get('state')!, ...(user ? { user } : {}) };
    return provider === 'google'
      ? send('GET', '/api/v1/auth/social/google/callback?' + new URLSearchParams(answer))
      : comeBackFromApple(answer);
  };
  // Apple posts a form from its own site.
  const comeBackFromApple = async (answer: Record<string, string>) => {
    const reply = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/social/apple/callback',
      remoteAddress: address(),
      headers: {
        origin: 'https://appleid.apple.com',
        'content-type': 'application/x-www-form-urlencoded',
        cookie: [...jar].map(([k, v]) => k + '=' + v).join('; '),
      },
      payload: new URLSearchParams(answer).toString(),
    });
    keep(reply);
    return reply;
  };
  return { send, visit, comeBackFromApple, jar };
}
const to = (reply: Reply) => String(reply.headers.location).replace(origin, '');
const google = (email: string, sub = 'g-' + randomUUID()) => ({
  sub,
  email,
  email_verified: true,
  name: 'منى أحمد',
});
const errorCode = (reply: Reply) => reply.json().error?.code as string | undefined;
const who = async (b: ReturnType<typeof browser>) =>
  (await b.send('GET', '/api/v1/session')).json().user?.id as string | undefined;

test('a new owner comes in with Google, gives a phone once, and always returns to the same account', async () => {
  const person = google(mail());
  const first = browser();
  assert.equal(to(await first.visit('google', person)), '/onboarding/social');
  const exchange = asked.at(-1)!;
  assert.equal(exchange.get('client_secret'), 'google-secret');
  assert.ok(exchange.get('code_verifier'));
  const pending = (await first.send('GET', '/api/v1/auth/social/pending')).json();
  assert.deepEqual(pending, {
    provider: 'google',
    name: 'منى أحمد',
    email: person.email,
    needs: 'phone',
  });
  const done = await first.send('POST', '/api/v1/auth/social/complete', {
    name: 'منى أحمد',
    phone: phone(),
  });
  assert.equal(done.statusCode, 201, done.body);
  assert.equal(done.json().next, '/onboarding');
  const id = await who(first);
  assert.ok(id);
  // Another device, and an email that changed at Google since: still the same account.
  const second = browser();
  assert.equal(to(await second.visit('google', { ...person, email: mail() })), '/onboarding');
  assert.equal(await who(second), id);
  // Nobody takes the account by signing up with its email.
  const thief = await browser().send('POST', '/api/v1/auth/merchant-register', {
    name: 'حد تاني',
    phone: phone(),
    email: person.email,
    password,
    locale: 'ar',
  });
  assert.equal(errorCode(thief), 'EMAIL_ALREADY_REGISTERED');
});

test('Apple: the form post works, a hidden email is never used as an address, and the name comes once', async () => {
  const person = {
    sub: 'a-' + randomUUID(),
    email: 'x' + randomInt(1e6) + '@privaterelay.appleid.com',
    email_verified: 'true',
  };
  const b = browser();
  const reply = await b.visit('apple', person, {
    user: JSON.stringify({ name: { firstName: 'سارة', lastName: 'علي' } }),
  });
  assert.equal(to(reply), '/onboarding/social');
  // Our side is signed with the key, for Apple, by our team.
  const [head, body, signature] = asked.at(-1)!.get('client_secret')!.split('.');
  assert.ok(
    createVerify('sha256')
      .update(head + '.' + body)
      .verify({ key: ec.publicKey, dsaEncoding: 'ieee-p1363' }, signature!, 'base64url'),
  );
  assert.equal(JSON.parse(Buffer.from(body!, 'base64url').toString()).iss, 'TEAM123456');
  assert.equal((await b.send('GET', '/api/v1/auth/social/pending')).json().name, 'سارة علي');
  await b.send('POST', '/api/v1/auth/social/complete', { name: 'سارة علي', phone: phone() });
  const id = await who(b);
  const { email } = (await db.query('SELECT email FROM users WHERE id=$1', [id])).rows[0];
  assert.match(email, /@phone\.invalid$/);
  const again = browser();
  assert.equal(to(await again.visit('apple', person)), '/onboarding');
  assert.equal(await who(again), id);
});

test('an existing account is joined only with its password, by email or by phone', async () => {
  const email = mail();
  const number = phone();
  const owner = browser();
  await owner.send('POST', '/api/v1/auth/merchant-register', {
    name: 'صاحب محل',
    phone: number,
    email,
    password,
    locale: 'ar',
  });
  const id = await who(owner);
  const person = google(email);
  const b = browser();
  // The confirmed address alone opens nothing.
  assert.equal(to(await b.visit('google', person)), '/onboarding/social');
  assert.equal(await who(b), undefined);
  assert.equal((await b.send('GET', '/api/v1/auth/social/pending')).json().needs, 'password');
  const wrong = await b.send('POST', '/api/v1/auth/social/join', { password: 'not-the-password' });
  assert.equal(errorCode(wrong), 'INVALID_CREDENTIALS');
  const joined = await b.send('POST', '/api/v1/auth/social/join', { password });
  assert.equal(joined.statusCode, 200, joined.body);
  assert.equal(await who(b), id);
  const later = browser();
  await later.visit('google', person);
  assert.equal(await who(later), id);
  // With another address (Apple's hidden one), the phone number finds the account.
  const apple = browser();
  await apple.visit('apple', { sub: 'a-' + randomUUID() });
  const taken = await apple.send('POST', '/api/v1/auth/social/complete', {
    name: 'صاحب محل',
    phone: number,
  });
  assert.equal(errorCode(taken), 'PHONE_ALREADY_REGISTERED');
  await apple.send('POST', '/api/v1/auth/social/join', { password, phone: number });
  assert.equal(await who(apple), id);
});

test('the password question cannot be guessed, even by starting over', async () => {
  const email = mail();
  await browser().send('POST', '/api/v1/auth/merchant-register', {
    name: 'صاحب محل',
    phone: phone(),
    email,
    password,
    locale: 'ar',
  });
  const answers: (string | undefined)[] = [];
  for (let round = 0; round < 5; round++) {
    const b = browser();
    await b.visit('google', google(email));
    for (let i = 0; i < 6; i++)
      answers.push(
        errorCode(await b.send('POST', '/api/v1/auth/social/join', { password: 'guess-' + i })),
      );
  }
  assert.equal(answers[5], 'LOGIN_LOCKED');
  assert.equal(answers.filter((code) => code === 'INVALID_CREDENTIALS').length, 20);
});

test('someone who uses both Google and Apple with one address gets one account', async () => {
  const email = mail();
  const b = browser();
  await b.visit('google', google(email));
  await b.send('POST', '/api/v1/auth/social/complete', { name: 'منى', phone: phone() });
  const id = await who(b);
  const other = browser();
  assert.equal(
    to(await other.visit('apple', { sub: 'a-' + randomUUID(), email, email_verified: true })),
    '/onboarding',
  );
  assert.equal(await who(other), id);
});

test('My account: connect, disconnect, never lose the last way in, and add a password', async () => {
  const b = browser();
  const person = google(mail());
  await b.visit('google', person);
  await b.send('POST', '/api/v1/auth/social/complete', { name: 'منى', phone: phone() });
  const id = await who(b);
  const only = await b.send('DELETE', '/api/v1/me/sign-in-methods/google');
  assert.equal(errorCode(only), 'SOCIAL_LAST_METHOD');
  // Connect Apple from inside, with a different address.
  const { url } = (await b.send('POST', '/api/v1/auth/social/apple/connect')).json();
  const appleId = { sub: 'a-' + randomUUID() };
  assert.equal(
    to(await b.visit('apple', appleId, { from: url })),
    '/merchant/account?social=linked',
  );
  const fresh = browser();
  await fresh.visit('apple', appleId);
  assert.equal(await who(fresh), id);
  // The same Apple id cannot be added to a second account.
  const other = browser();
  await other.visit('google', google(mail()));
  await other.send('POST', '/api/v1/auth/social/complete', { name: 'علي', phone: phone() });
  const again = (await other.send('POST', '/api/v1/auth/social/apple/connect')).json().url;
  assert.equal(
    to(await other.visit('apple', appleId, { from: again })),
    '/merchant/account?social=used',
  );
  assert.equal((await b.send('DELETE', '/api/v1/me/sign-in-methods/google')).statusCode, 200);
  const set = await b.send('POST', '/api/v1/auth/password/set', { password });
  assert.equal(set.json().password, true);
  // A second time it must go through "change", which asks for the old one.
  const twice = await b.send('POST', '/api/v1/auth/password/set', { password: password + 'x' });
  assert.equal(twice.statusCode, 403);
});

test('answers that were not asked for by this browser, or not signed by the provider, open nothing', async () => {
  const person = google(mail());
  const owner = browser();
  await owner.visit('google', person);
  await owner.send('POST', '/api/v1/auth/social/complete', { name: 'منى', phone: phone() });
  // Someone else's answer sent to a browser that never started.
  const start = await owner.send('GET', '/api/v1/auth/social/google/start?lang=ar');
  const asking = start.headers.location!;
  const victim = browser();
  assert.equal(to(await victim.visit('google', person, { from: asking })), '/login?social=expired');
  assert.equal(await who(victim), undefined);
  for (const bad of [
    { key: stranger },
    { tamper: { aud: 'another-app' } },
    { tamper: { iss: 'https://evil.test' } },
    { tamper: { nonce: 'other' } },
    { tamper: { exp: 1000 } },
  ]) {
    const b = browser();
    assert.equal(to(await b.visit('google', person, bad)), '/login?social=failed');
    assert.equal(await who(b), undefined);
  }
  // An address the provider did not confirm is not used at all.
  const b = browser();
  await b.visit('google', { ...google(person.email), email_verified: false });
  assert.equal((await b.send('GET', '/api/v1/auth/social/pending')).json().email, null);
  // Cancelling just goes back.
  const c = browser();
  const url = new URL((await c.send('GET', '/api/v1/auth/social/apple/start')).headers.location!);
  const back = await c.comeBackFromApple({
    state: url.searchParams.get('state')!,
    error: 'user_cancelled_authorize',
  });
  assert.equal(to(back), '/login');
});

test('team, cashier and customer accounts do not come in this way; other sessions do not block it', async () => {
  const admin = (await db.query("SELECT id FROM users WHERE global_role='platform_admin' LIMIT 1"))
    .rows[0].id;
  const sub = 'g-' + randomUUID();
  await db.query("INSERT INTO user_identities(provider,subject,user_id) VALUES('google',$1,$2)", [
    sub,
    admin,
  ]);
  assert.equal(
    to(await browser().visit('google', { ...google(mail(), sub) })),
    '/login?social=blocked',
  );
  // Still signed in as one owner, without that session's token: another person signs in fine.
  const b = browser();
  await b.visit('google', google(mail()));
  await b.send('POST', '/api/v1/auth/social/complete', { name: 'منى', phone: phone() });
  const first = await who(b);
  const next = google(mail());
  await b.visit('google', next);
  const reply = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/social/complete',
    headers: { origin, cookie: [...b.jar].map(([k, v]) => k + '=' + v).join('; ') },
    remoteAddress: address(),
    payload: { name: 'علي', phone: phone() },
  });
  assert.equal(reply.statusCode, 201, reply.body);
  assert.ok(first);
});

test('without the keys nothing is offered', async () => {
  const { app: plain } = await buildApp({
    APP_ENV: 'test',
    LOG_LEVEL: 'silent',
    GOOGLE_SIGNIN_CLIENT_ID: '',
    GOOGLE_SIGNIN_CLIENT_SECRET: '',
  });
  assert.deepEqual((await plain.inject('/api/v1/auth/config')).json().social, []);
  assert.equal((await plain.inject('/api/v1/auth/social/google/start')).statusCode, 404);
  await plain.close();
});
