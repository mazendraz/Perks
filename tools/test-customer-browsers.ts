/**
 * One customer, one phone, several browsers: the first sign-up, a second shop, a shop visited before,
 * My Cards, a browser that does not know the customer, and a lost connection.
 *   npx tsx tools/test-customer-browsers.ts
 * Chromium runs with its real WebAuthn code and a virtual phone lock. WebKit has no virtual lock, so
 * there the page gets a stand-in that signs like one. Neither replaces a check on a real phone.
 * Needs a local database (npm run db:up, db:migrate) and a web build (npm run build).
 */
import {
  chromium,
  devices,
  webkit,
  type Browser,
  type BrowserContext,
  type Page,
} from 'playwright';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import { createServer, type AddressInfo } from 'node:net';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import pg from 'pg';
import { readConfig } from '../apps/api/src/config.js';
import { buildApp } from '../apps/api/src/server.js';
import { walletRestoreToken } from '../apps/api/src/wallet/restore.js';
import { ids, seed } from '../db/seed.js';

const c = readConfig(),
  database = new URL(c.DATABASE_MIGRATOR_URL!);
assert.ok(['development', 'test'].includes(c.APP_ENV) && database.hostname === '127.0.0.1');
const reservation = createServer();
await new Promise<void>((ready) => reservation.listen(0, '127.0.0.1', ready));
const port = (reservation.address() as AddressInfo).port;
await new Promise<void>((ready) => reservation.close(() => ready()));
// Passkeys need a name, not an IP address: browsers accept "localhost" without HTTPS.
const origin = 'http://localhost:' + port;
const db = new pg.Client({ connectionString: c.DATABASE_MIGRATOR_URL });
await db.connect();
await seed(db);
const { app } = await buildApp({
  APP_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: port,
  PUBLIC_APP_ORIGIN: origin,
  TRUSTED_PROXIES: '127.0.0.1/32',
  LOG_LEVEL: 'silent',
});
const shots = process.env.NUQTA_SHOTS;
if (shots) await mkdir(shots, { recursive: true });

// ---- The stand-in lock: one key per customer phone, shared by all of that phone's browsers.
type Key = { id: string; handle: string; key: KeyObject; spki: string };
const phones = new Map<string, Key[]>();
const b64 = (value: Buffer) => value.toString('base64url'),
  sha = (value: string | Buffer) => createHash('sha256').update(value).digest();
const signedData = (flags: number, extra: Buffer = Buffer.alloc(0)) =>
  Buffer.concat([sha('localhost'), Buffer.from([flags, 0, 0, 0, 0]), extra]);
app.post<{ Params: { phone: string }; Body: { challenge: string; handle?: string } }>(
  '/__lock/:phone',
  { config: { rateLimit: false } },
  async (req, reply) => {
    const keys = phones.get(req.params.phone) ?? [];
    phones.set(req.params.phone, keys);
    const client = (type: string) =>
      Buffer.from(JSON.stringify({ type, challenge: req.body.challenge, origin }));
    if (req.body.handle) {
      const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' }),
        id = randomBytes(20);
      const key: Key = {
        id: b64(id),
        handle: req.body.handle,
        key: privateKey,
        spki: b64(publicKey.export({ type: 'spki', format: 'der' })),
      };
      keys.push(key);
      return {
        id: key.id,
        client: b64(client('webauthn.create')),
        data: b64(signedData(0x45, Buffer.concat([Buffer.alloc(16), Buffer.from([0, 20]), id]))),
        spki: key.spki,
      };
    }
    const key = keys.at(-1);
    if (!key) return reply.code(404).send({});
    const data = signedData(0x05),
      json = client('webauthn.get');
    return {
      id: key.id,
      client: b64(json),
      data: b64(data),
      signature: b64(sign('sha256', Buffer.concat([data, sha(json)]), key.key)),
      handle: key.handle,
    };
  },
);
export const standIn = (phone: string) => `(() => {
  const text = (v) => btoa(String.fromCharCode(...new Uint8Array(v))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
  const bytes = (v) => Uint8Array.from(atob(v.replace(/-/g,'+').replace(/_/g,'/')), (c) => c.charCodeAt(0)).buffer;
  const ask = async (body) => {
    const r = await fetch('/__lock/${phone}', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new DOMException('none', 'NotAllowedError');
    return r.json();
  };
  window.PublicKeyCredential = class { static async isUserVerifyingPlatformAuthenticatorAvailable() { return true; } };
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: {
    create: async ({ publicKey: p }) => {
      const a = await ask({ challenge: text(p.challenge), handle: text(p.user.id) });
      return { id: a.id, response: { clientDataJSON: bytes(a.client), getAuthenticatorData: () => bytes(a.data), getPublicKey: () => bytes(a.spki), getPublicKeyAlgorithm: () => -7 } };
    },
    get: async ({ publicKey: p }) => {
      const a = await ask({ challenge: text(p.challenge) });
      return { id: a.id, response: { clientDataJSON: bytes(a.client), authenticatorData: bytes(a.data), signature: bytes(a.signature), userHandle: bytes(a.handle) } };
    },
  } });
})();`;

/** A phone whose sheet the customer closes. */
const closedLock = `Object.defineProperty(window, 'PublicKeyCredential', { value: class {
    static async isUserVerifyingPlatformAuthenticatorAvailable() { return true; } } });
  Object.defineProperty(navigator, 'credentials', { value: {
    get: async () => { throw new DOMException('closed', 'NotAllowedError'); } } });`;

await app.register(fastifyStatic, { root: resolve('apps/web/dist'), serve: false });
app.get('/*', { config: { rateLimit: false } }, (req, reply) => {
  const path = new URL(req.url, origin).pathname;
  if (/^\/(api|health|internal)(\/|$)/.test(path))
    return reply.code(404).send({ error: { code: 'NOT_FOUND' } });
  return reply.sendFile(/\.[a-z0-9]+$/i.test(path) ? path.slice(1) : 'index.html');
});
await app.listen({ host: '127.0.0.1', port });

type Shop = { id: string; slug: string; code: string };
const shop = async (id: string, branch: string, owner: string): Promise<Shop> => {
  const code = randomBytes(24).toString('base64url');
  await db.query(
    "INSERT INTO placements(merchant_id,branch_id,label,kind,public_code,created_by) VALUES($1,$2,'Browsers','stand',$3,$4)",
    [id, branch, code, owner],
  );
  const slug = (await db.query('SELECT slug FROM merchants WHERE id=$1', [id])).rows[0].slug;
  return { id, slug, code };
};
const A = await shop(ids.merchantA, ids.branchA, ids.ownerA),
  B = await shop(ids.merchantB, ids.branchB, ids.ownerB);

/** The phone's own lock in Chromium. Its passkeys follow the customer between browsers, as synced
 * passkeys do on a real phone. */
type Credential = { signCount: number; [key: string]: unknown };
class ChromiumLock {
  saved: Credential[] = [];
  private current?: { read: () => Promise<Credential[]> };
  async attach(page: Page) {
    await this.sync();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    for (const credential of this.saved)
      await cdp.send('WebAuthn.addCredential', {
        authenticatorId,
        credential: credential as never,
      });
    this.current = {
      read: async () =>
        (await cdp.send('WebAuthn.getCredentials', { authenticatorId }))
          .credentials as unknown as Credential[],
    };
  }
  async sync() {
    if (this.current) this.saved = await this.current.read();
    this.current = undefined;
  }
}

type Project = { name: string; browser: Browser; options: object; real: boolean };
async function run({ name, browser, options, real }: Project) {
  const errors: string[] = [],
    contexts: BrowserContext[] = [],
    lock = new ChromiumLock(),
    phone = name.replace(/\W/g, '') + Date.now();
  const pass = (text: string) => console.log('PASS ' + name + ': ' + text);
  const shot = async (page: Page, file: string) => {
    if (shots) await page.screenshot({ path: `${shots}/${name}-${file}.png`, fullPage: true });
  };
  /** A browser with its own cookies: Safari, Chrome, an in-app browser or the home-screen app. */
  const open = async (
    path: string,
    { locked = true as boolean | 'closed', lang = 'en-US' } = {},
  ) => {
    const context = await browser.newContext({
      ...options,
      locale: lang,
      baseURL: origin,
      extraHTTPHeaders: {
        'x-forwarded-for': '2001:db8:' + randomBytes(12).toString('hex').match(/.{4}/g)!.join(':'),
      },
    });
    contexts.push(context);
    context.setDefaultTimeout(15000);
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    if (locked === true && real) await lock.attach(page);
    else if (locked === true) await context.addInitScript(standIn(phone));
    else if (locked === 'closed') await context.addInitScript(closedLock);
    else
      await context.addInitScript(() => {
        Object.defineProperty(window, 'PublicKeyCredential', { value: undefined });
      });
    await page.goto(origin + path);
    return { context, page };
  };
  const number = () => '010' + String(randomBytes(4).readUInt32BE()).padStart(10, '0').slice(-8);
  const nameField = (page: Page) => page.getByLabel('Your name', { exact: true });
  const button = (page: Page, text: string) =>
    page.getByRole('button', { name: text, exact: true });
  const onCard = (page: Page) =>
    page
      .waitForURL(/\/customer\/[0-9a-f-]{36}/)
      .then(() =>
        page.getByRole('progressbar', { name: 'Stamp progress', exact: true }).first().waitFor(),
      );
  const cards = (page: Page) =>
    page.evaluate(async () => {
      const r = await fetch('/api/v1/me/memberships', {
        headers: { 'x-nuqta-workspace': 'customer' },
      });
      return ((await r.json()).cards as { merchant_slug: string }[])
        .map((card) => card.merchant_slug)
        .sort();
    });
  const signUp = async (page: Page, mobile: string) => {
    await nameField(page).fill('Mona Ahmed');
    await page.getByLabel('Mobile number', { exact: true }).fill(mobile);
    await page
      .getByLabel('I accept the program, reward and privacy terms', { exact: true })
      .check();
    await button(page, 'Open my card').click();
    await button(page, 'Yes, open my card').click();
  };

  try {
    // 1. The only time a name and number are typed.
    const mobile = number(),
      first = await open('/p/' + A.code);
    await signUp(first.page, mobile);
    await onCard(first.page);
    await button(first.page, 'Turn on').waitFor();
    await shot(first.page, '1-card-with-offer');
    await button(first.page, 'Turn on').click();
    await first.page.getByText('Your cards open in any browser', { exact: true }).waitFor();
    pass('first visit: name and number, then the phone lock is turned on with one tap');

    // 2. A new shop in the same browser.
    await first.page.goto(origin + '/p/' + B.code);
    await button(first.page, 'Add this card').waitFor();
    assert.equal(await nameField(first.page).count(), 0);
    assert.equal(await first.page.locator('form input[required]').count(), 0);
    await shot(first.page, '2-one-tap');
    await button(first.page, 'Add this card').click();
    await onCard(first.page);
    assert.deepEqual(await cards(first.page), [A.slug, B.slug].sort());
    pass('a new shop is added with one tap, no fields');

    // 3. A shop visited before, from the shop's code and from a plain link; Back leaves the page.
    for (const path of ['/p/' + A.code, '/join/' + A.slug]) {
      await first.page.goto('about:blank');
      await first.page.goto(origin + path);
      await onCard(first.page);
    }
    await first.page.goBack();
    assert.equal(first.page.url(), 'about:blank');
    pass('a shop visited before opens its card directly, and Back does not come back to it');

    // 4. The home-screen app has its own cookies: one unlock, every card.
    const home = await open('/app');
    await home.page.waitForURL('**/login');
    await home.page.goto(origin + '/customer');
    await shot(home.page, '4-my-cards-unknown');
    await button(home.page, 'I have Perks cards, open them').click();
    await home.page.getByRole('heading', { name: 'My cards', exact: true }).waitFor();
    assert.deepEqual(await cards(home.page), [A.slug, B.slug].sort());
    pass('My Cards in the home-screen app shows every card after one unlock');

    // 5. An unknown browser at a shop the customer already visits.
    const known = await open('/p/' + A.code);
    await button(known.page, 'I have Perks cards, open them').waitFor();
    await shot(known.page, '5-unknown-browser');
    await button(known.page, 'I have Perks cards, open them').click();
    await onCard(known.page);
    pass('an unknown browser at a visited shop: one unlock and the card is open');

    // 6. Typed the number again instead: the ways back, then straight to the card.
    const typed = await open('/join/' + B.slug);
    await signUp(typed.page, mobile);
    await typed.page.getByText('You already have a Perks account', { exact: true }).waitFor();
    await shot(typed.page, '6-restore');
    await button(typed.page, 'I have Perks cards, open them').click();
    await onCard(typed.page);
    pass('typing a known number leads to the unlock, then to the card');

    // 7. My Cards already open while another browser adds a shop.
    // Someone else, on their own phone.
    await lock.sync();
    lock.saved = [];
    const other = number(),
      app1 = await open('/p/' + A.code);
    await signUp(app1.page, other);
    await onCard(app1.page);
    await button(app1.page, 'Turn on').click();
    await app1.page.getByText('Your cards open in any browser', { exact: true }).waitFor();
    await app1.page.goto(origin + '/customer');
    await app1.page.getByRole('heading', { name: 'My cards', exact: true }).waitFor();
    const scan = await open('/p/' + B.code);
    await button(scan.page, 'I have Perks cards, open them').click();
    await button(scan.page, 'Add this card').click();
    await onCard(scan.page);
    await app1.page.getByText(/Card \d of 2/).waitFor({ timeout: 45000 });
    pass('a card added in another browser appears in My Cards by itself');

    // 8. No phone lock here (a browser inside another app): other ways, the cashier last.
    const inApp = await open('/join/' + B.slug, { locked: false });
    await nameField(inApp.page).waitFor();
    assert.equal(await button(inApp.page, 'I have Perks cards, open them').count(), 0);
    await signUp(inApp.page, other);
    await inApp.page.getByText('From your Wallet', { exact: true }).waitFor();
    assert.equal(await inApp.page.locator('.pairing-code').count(), 0);
    await shot(inApp.page, '8-no-lock');
    // The Wallet link opens another tab of the same browser; this tab carries on by itself.
    const member = (
      await db.query(
        `SELECT m.id FROM memberships m JOIN customer_identities i ON i.customer_id=m.user_id
        WHERE i.phone_e164=$1 AND m.merchant_id=$2`,
        ['+2' + other, A.id],
      )
    ).rows[0].id as string;
    const wallet = await inApp.context.newPage();
    await wallet.goto(
      origin +
        '/customer/open?w=' +
        encodeURIComponent(walletRestoreToken(member, 1, readConfig().AUTH_PEPPER)),
    );
    await onCard(wallet);
    await inApp.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await onCard(inApp.page);
    pass('without a phone lock, a Wallet card restores the account and the shop page carries on');

    // 9. Nothing saved in this phone, or the customer closed the sheet.
    const nothing = await open('/join/' + A.slug, { locked: 'closed' });
    await button(nothing.page, 'I have Perks cards, open them').click();
    await nothing.page.getByText(/^Not opened\./).waitFor();
    assert.equal(await nameField(nothing.page).count(), 1);
    pass('closing the phone sheet explains itself and keeps the form');

    // 10. No answer from the server is never a new sign-up.
    for (const [what, pattern] of [
      ['session', '**/api/v1/session'],
      ['shop', '**/api/v1/public/merchants/*'],
      ['cards', '**/api/v1/me/memberships'],
    ] as const)
      for (const failure of ['offline', '503'] as const) {
        await first.page.goto('about:blank');
        await first.context.route(pattern, (route) =>
          failure === 'offline'
            ? route.abort('failed')
            : route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE' } } }),
        );
        await first.page.goto(origin + '/join/' + A.slug);
        await button(first.page, 'Try again').waitFor();
        assert.equal(await nameField(first.page).count(), 0, what + ' ' + failure);
        if (what === 'session' && failure === 'offline') await shot(first.page, '10-retry');
        await first.context.unroute(pattern);
        await button(first.page, 'Try again')
          .click()
          .catch(() => {});
        await onCard(first.page);
      }
    pass('a lost connection or a server error offers a retry, then opens the card');

    // 11. A signal drop while typing does not wipe the form.
    const typing = await open('/join/' + A.slug);
    await nameField(typing.page).fill('Half filled');
    await typing.context.route('**/api/v1/session', (route) => route.abort('failed'));
    await typing.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await typing.page.waitForTimeout(800);
    assert.equal(await nameField(typing.page).inputValue(), 'Half filled');
    pass('a signal drop while typing keeps what was typed');

    // 12. Arabic, and nothing wider than the phone.
    for (const [path, page] of [
      ['/join/' + A.slug, (await open('/join/' + A.slug, { lang: 'ar-EG' })).page],
      ['/customer', (await open('/customer', { lang: 'ar-EG' })).page],
      ['/customer/restore', (await open('/customer/restore', { lang: 'ar-EG' })).page],
    ] as const) {
      await page.getByRole('button', { name: 'عندي كروت Perks، افتحها', exact: true }).waitFor();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
        ),
        path + ' is wider than the screen',
      );
      await shot(page, '12-ar' + path.replaceAll('/', '-'));
    }
    pass('Arabic pages offer the unlock and fit the screen');
    assert.deepEqual(errors, [], 'page errors');
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
}

const wanted = (process.env.NUQTA_BROWSERS || 'android,desktop,iphone').split(',');
let failed = false;
try {
  for (const name of wanted) {
    const apple = name === 'iphone';
    const browser = apple
      ? await webkit.launch()
      : await chromium.launch({ executablePath: process.env.NUQTA_CHROMIUM || undefined });
    try {
      await run({
        name,
        browser,
        real: !apple,
        options: apple ? devices['iPhone 15'] : name === 'android' ? devices['Pixel 7'] : {},
      });
    } catch (error) {
      failed = true;
      console.error('FAIL ' + name, error);
    } finally {
      await browser.close();
    }
  }
} finally {
  await app.close();
  await db.end();
}
if (failed) process.exitCode = 1;
