/**
 * The template an owner picks is what customers see when they open the menu, on the first page as
 * much as inside: picked in the real editor, published, then opened as a customer. Every template
 * is also opened on a phone and a tablet, both ways, with nothing wider than the screen. Needs no database: the
 * API is answered here. MENU_SHOTS=<folder> also saves a picture of each.
 */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';
import { createServer, type Plugin } from 'vite';
import type { MerchantMenu } from '../packages/contracts/src/merchant-menu.js';
import { menuStyles } from '../apps/web/src/features/menu/menu-theme.js';
import { sampleCategories } from '../apps/web/src/features/menu/menu-sample.js';

const shots = process.env.MENU_SHOTS;
const code = 'a'.repeat(32);
const uuid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const shop = {
  id: uuid(10),
  name: 'كافيه بيركس',
  font: 'cairo',
  primary: '#181b38',
  accent: '#c3f53c',
  surface: '#f5f5f2',
  logoAssetId: null,
};
const branches = [{ id: uuid(9), name: 'الفرع', address: '', located: false }];
const starting = (): MerchantMenu => ({
  title: { ar: 'منيو رمضان', en: 'Ramadan menu' },
  description: { ar: '', en: '' },
  layout: 'photo',
  hero: 'compact',
  // How a shop that once tapped "Warm café" was left: every template behind the same first page.
  look: { start: 'home', hero: 'tall' },
  categories: sampleCategories('mixed'),
});

// The owner's editor alone on a page, compiled by the same server as the app.
const editorPage = '/__menu-editor';
const harness: Plugin = {
  name: 'menu-editor-page',
  resolveId: (id) => (id === '/__menu-editor.js' ? id : undefined),
  load: (id) =>
    id === '/__menu-editor.js'
      ? `import { createElement } from 'react';
         import { createRoot } from 'react-dom/client';
         import '/src/styles.css';
         import '/src/features.css';
         import '/src/design.css';
         import '/src/mobile.css';
         import '/src/polish.css';
         import { MenuEditor } from '/src/features/menu/MenuEditor.tsx';
         createRoot(document.getElementById('root')).render(
           createElement(MenuEditor, { merchantId: '${shop.id}', lang: 'ar' }));`
      : undefined,
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url !== editorPage) return next();
      void server
        .transformIndexHtml(
          editorPage,
          '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"></head><body>' +
            '<div id="root"></div><script type="module" src="/__menu-editor.js"></script></body></html>',
        )
        .then((html) => res.setHeader('Content-Type', 'text/html').end(html), next);
    });
  },
};

const server = await createServer({
  configFile: 'apps/web/vite.config.ts',
  root: 'apps/web',
  plugins: [harness],
  server: { port: 0, host: '127.0.0.1', strictPort: false },
  logLevel: 'error',
});
await server.listen();
const origin = server.resolvedUrls!.local[0]!.replace(/\/$/, '');
const browser = await chromium.launch({
  ...(process.platform === 'win32' ? { channel: 'chrome' } : {}),
  headless: true,
});

/** What the server keeps for one shop: the draft, and what customers get. */
type Shop = { draft: MerchantMenu; live: MerchantMenu; revision: number };
async function open(shopMenu: Shop, viewport: { width: number; height: number }) {
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(10_000);
  const state = () => ({
    menu: shopMenu.draft,
    live: shopMenu.live,
    revision: shopMenu.revision,
    publicUrl: `${origin}/menu/${code}`,
    published: true,
    hasUnpublishedChanges: JSON.stringify(shopMenu.draft) !== JSON.stringify(shopMenu.live),
    brand: shop,
    loyalty: null,
    ordering: true,
    level: 'orders',
    branches,
  });
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const picture = /\/images\/sample-([\w-]+)$/.exec(path)?.[1];
    if (picture) return route.fulfill({ path: `apps/web/public/menu-sample/${picture}.webp` });
    if (/\/public\/menus\/[^/]+$/.test(path))
      return route.fulfill({
        json: { menu: shopMenu.live, loyalty: null, branches, merchant: shop, ordering: true },
      });
    if (path.endsWith(`/merchants/${shop.id}/menu`)) {
      if (request.method() === 'PUT') {
        const body = request.postDataJSON() as { action: string; menu: MerchantMenu };
        shopMenu.draft = body.menu;
        if (body.action === 'publish') shopMenu.live = body.menu;
        shopMenu.revision++;
      }
      return route.fulfill({ json: state() });
    }
    if (path.endsWith('/csrf')) return route.fulfill({ json: { csrfToken: 'x' } });
    if (path.endsWith('/branches')) return route.fulfill({ json: { branches: [] } });
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND' } } });
  });
  return page;
}
const shoot = async (page: Page, name: string) => {
  if (!shots) return;
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(shots, name + '.png') });
};

/** Stories have no room for the menu's name; every other template prints it once. */
const named = (style: string) => (style === 'stories' ? 0 : 1);

/** The customer's page opens on this template's own first page, which leads into the template. */
const homes = new Map<string, string>();
async function opensHome(shopMenu: Shop, style: string, width: number, height: number) {
  const page = await open(shopMenu, { width, height });
  await page.goto(`${origin}/menu/${code}?lang=ar`);
  await page.locator('.menu-view.at-home.style-' + style).waitFor();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(wide <= 1, `${style} first page at ${width}: ${wide}px wider than the screen`);
  assert.equal(await page.getByText('منيو رمضان', { exact: true }).count(), 1, style);
  // What makes each first page itself: how it lays out the best sellers and the sections.
  const drawn = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '.mv-sections, .mv-best-row, .mv-best-lines, .mv-deck, .mv-feature',
      ),
    ]
      .map((part) => part.className)
      .join(' | '),
  );
  homes.set(style, drawn);
  await shoot(page, `home-${style}-${width}`);
  await page.locator('.mv-sections button').nth(1).click();
  await page.locator('.mv-body').waitFor();
  assert.equal(await page.locator('.at-home').count(), 0, style + ': a section opens the template');
  await page.locator('.mv-home-button').click();
  await page.locator('.at-home').waitFor();
  await page.close();
}
/** Without a first page, the menu opens straight inside the template. */
async function opensOn(shopMenu: Shop, style: string, width: number, height: number) {
  const page = await open(shopMenu, { width, height });
  await page.goto(`${origin}/menu/${code}?lang=ar`);
  await page.locator('.menu-view').waitFor();
  await page.locator('.mv-body').waitFor({ timeout: 3000 });
  assert.equal(await page.locator('.at-home').count(), 0, style + ': opened on the first page');
  assert.equal(await page.locator('.menu-view.style-' + style).count(), 1, style);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(wide <= 1, `${style} at ${width}: ${wide}px wider than the screen`);
  // The menu's own name is printed once, and the side bar keeps each icon above its name.
  assert.equal(await page.getByText('منيو رمضان', { exact: true }).count(), named(style), style);
  const beside = await page.locator('.mv-rail a').evaluateAll(
    (links) =>
      links.filter((link) => {
        const [icon, name] = [...link.children].map((part) => part.getBoundingClientRect());
        return icon!.bottom > name!.top;
      }).length,
  );
  assert.equal(beside, 0, style + ': an icon beside its name');
  await shoot(page, `${style}-${width}`);
  await page.close();
}

try {
  const mine: Shop = { draft: starting(), live: starting(), revision: 1 };
  const editor = await open(mine, { width: 1365, height: 900 });
  await editor.goto(origin + editorPage);
  await editor.getByRole('tab', { name: 'الشكل' }).click();
  const send = async () => {
    const before = mine.live;
    await editor.locator('.me-publish').click();
    await editor.getByRole('dialog').getByRole('button', { name: 'انشر', exact: true }).click();
    for (let n = 0; mine.live === before && n < 50; n++) await editor.waitForTimeout(100);
    assert.notEqual(mine.live, before, 'the menu was published');
  };

  // A shop that opens on a first page picks another template: customers see it at once, there.
  await editor.locator('.me-style', { hasText: 'قايمة أسعار' }).click();
  await shoot(editor, 'editor');
  await send();
  assert.equal(mine.live.layout, 'price');
  assert.equal(mine.live.look?.start, 'home', 'the owner’s choice of a first page is kept');
  await opensHome(mine, 'price', 390, 844);

  // The owner can still open straight on the template.
  await editor.locator('input[name=menu-start]').nth(1).check({ force: true });
  await send();
  await opensOn(mine, 'price', 390, 844);
  await editor.close();
  console.log('PASS the template picked in the editor is what customers open');

  const jobs = menuStyles.flatMap((style) =>
    [
      [390, 844],
      [820, 1180],
    ].map(([width, height]) => ({ style, width: width!, height: height! })),
  );
  await Promise.all(
    [0, 1, 2].map(async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        const menu = { ...starting(), layout: job.style, look: { start: 'browse' as const } };
        await opensOn({ draft: menu, live: menu, revision: 1 }, job.style, job.width, job.height);
        const first = { ...menu, look: { start: 'home' as const } };
        await opensHome(
          { draft: first, live: first, revision: 1 },
          job.style,
          job.width,
          job.height,
        );
      }
    }),
  );
  assert.equal(new Set(homes.values()).size, menuStyles.length, 'every first page is its own');
  console.log(`PASS all ${menuStyles.length} templates open on a phone and a tablet`);
} finally {
  await browser.close();
  await server.close();
}
