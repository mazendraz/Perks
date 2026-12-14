// Temporary repro (deleted after use): does a second tab on the same phone remember the customer?
import { chromium, webkit } from 'playwright';
import { resolve } from 'node:path';
import { randomInt } from 'node:crypto';
import fastifyStatic from '@fastify/static';
import { buildApp } from '../apps/api/src/server.js';
const out = process.argv[2]!;
const port = 47000 + Math.floor(Math.random() * 1000),
  origin = 'http://127.0.0.1:' + port;
const { app } = await buildApp({
  APP_ENV: 'development',
  HOST: '127.0.0.1',
  PORT: port,
  PUBLIC_APP_ORIGIN: origin,
  COOKIE_SECURE: 'false',
  LOG_LEVEL: 'silent',
  APPLE_WALLET_ENABLED: 'false',
  GOOGLE_WALLET_ENABLED: 'false',
});
await app.register(fastifyStatic, { root: resolve('apps/web/dist'), serve: false });
app.get('/*', (req, reply) => {
  const path = req.url.split('?')[0]!;
  if (path.startsWith('/api/')) return reply.code(404).send();
  return reply.sendFile(/\.[a-z0-9]+$/i.test(path) ? path.slice(1) : 'index.html');
});
await app.listen({ port, host: '127.0.0.1' });
const browser = process.env.WEBKIT
  ? await webkit.launch()
  : await chromium.launch({ channel: 'msedge' });
const phone = '0155' + String(randomInt(0, 10_000_000)).padStart(7, '0');
const log = (s: string) => console.log(s);
try {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
    locale: 'ar-EG',
  });
  if (process.env.WITH_OWNER) {
    const { readFileSync } = await import('node:fs');
    const lines = readFileSync('.local/seed-logins.txt', 'utf8')
      .split('\n')
      .map((l) => l.trim());
    const i = lines.findIndex((l) => l.includes('owner@bunn.test'));
    const password = lines[i + 1]!.replace(/^Password:\s*/, '');
    const o = await ctx.newPage();
    await o.goto(origin + '/login');
    await o.locator('input[type=email]').fill('owner@bunn.test');
    await o.locator('input[type=password]').fill(password);
    await o.locator('input[type=password]').press('Enter');
    await o.waitForURL(/\/merchant/, { timeout: 15000 }).catch(() => undefined);
    log('Owner signed in: ' + new URL(o.url()).pathname);
  }
  const t1 = await ctx.newPage();
  ctx.on('response', (r) => {
    if (r.url().includes('/api/'))
      log('  api ' + r.request().method() + ' ' + new URL(r.url()).pathname + ' -> ' + r.status());
  });
  ctx.on('console', (m) => log('  console ' + m.type() + ': ' + m.text()));
  await t1.goto(origin + '/join/bunn');
  await t1.locator('input[autocomplete=name]').fill('منى أحمد');
  await t1
    .locator('input[type=tel], input[inputmode=tel], input[inputmode=numeric]')
    .first()
    .fill(phone);
  await t1.locator('input[type=checkbox]').first().check();
  await t1.locator('button.primary.full').click();
  await t1.getByRole('button', { name: 'أيوه، افتح الكارت' }).click();
  await t1.waitForURL(/\/customer\//, { timeout: 15000 }).catch(() => undefined);
  log('T1 after register: ' + new URL(t1.url()).pathname);
  await t1.screenshot({ path: out + '/t1.png' });
  for (const [name, path] of [
    ['T2 same shop new tab', '/join/bunn'],
    ['T3 other shop new tab', '/join/lamsa'],
    ['T4 home new tab', '/'],
    ['T5 cards new tab', '/customer'],
    ['T6 app new tab', '/app'],
    ['T7 root SPA new tab', '/'],
  ] as const) {
    const t = await ctx.newPage();
    await t.goto(origin + path);
    await t.waitForTimeout(2500);
    const phoneField = await t.locator('input[type=tel], input[inputmode=tel]').count();
    log(name + ': url=' + new URL(t.url()).pathname + ' phoneFieldShown=' + (phoneField > 0));
    await t.screenshot({ path: out + '/' + name.split(' ')[0] + '.png' });
    if (name.startsWith('T2') && phoneField) {
      // The customer types the same number again in the second tab.
      await t.locator('input[autocomplete=name]').fill('منى أحمد');
      await t.locator('input[type=tel], input[inputmode=tel]').first().fill(phone);
      await t.locator('input[type=checkbox]').first().check();
      await t.locator('button.primary.full').click();
      await t.waitForTimeout(3000);
      const err = await t.locator('[role=alert]').allInnerTexts();
      log(
        'T2 typed same number again: url=' +
          new URL(t.url()).pathname +
          ' alerts=' +
          JSON.stringify(err),
      );
      await t.screenshot({ path: out + '/T2-after.png' });
    }
  }
} finally {
  await browser.close();
  await app.close();
}
