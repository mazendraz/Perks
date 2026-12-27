/**
 * Opening a section from the menu's first page lands on that section, in every template, on a
 * phone and on a computer, with the menu's own photos loading late. Needs no database: the menu
 * is made here and answered in the browser.
 */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const names = ['قهوة سخنة', 'قهوة مقطّرة', 'حلويات', 'عصاير', 'فطار'];
const layouts = [
  'photo',
  'picks',
  'price',
  'explore',
  'carousel',
  'accordion',
  'build',
  'sidebar',
  'stories',
];
const menu = (layout: string) => ({
  title: { ar: 'منيو', en: '' },
  description: { ar: '', en: '' },
  layout,
  hero: 'compact',
  look: { start: 'home' },
  categories: names.map((name, at) => ({
    id: id(at + 1),
    name: { ar: name, en: '' },
    items: Array.from({ length: 6 }, (_, n) => ({
      id: id((at + 1) * 100 + n),
      name: { ar: `${name} ${n + 1}`, en: '' },
      description: { ar: 'وصف', en: '' },
      price: 5000,
      available: true,
      image: id((at + 1) * 1000 + n),
    })),
  })),
});
const answer = (layout: string) => ({
  menu: menu(layout),
  loyalty: null,
  branches: [{ id: id(9), name: 'الفرع', orders: 'off', address: '', located: false }],
  merchant: {
    id: id(10),
    font: 'cairo',
    name: 'كافيه',
    accent: '#c08a4b',
    primary: '#5b3a24',
    surface: '#fdf6ee',
    logoAssetId: null,
  },
  ordering: false,
});
const picture = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const server = await createServer({
  configFile: 'apps/web/vite.config.ts',
  root: 'apps/web',
  server: { port: 0, host: '127.0.0.1', strictPort: false },
  logLevel: 'error',
});
await server.listen();
const origin = server.resolvedUrls!.local[0]!.replace(/\/$/, '');
const browser = await chromium.launch({
  ...(process.platform === 'win32' ? { channel: 'chrome' } : {}),
  headless: true,
});
const wrong: string[] = [];
let opened = 0;
const jobs = layouts.flatMap((layout) =>
  [
    { width: 375, height: 667 },
    { width: 1440, height: 720 },
  ].map((viewport) => ({ layout, viewport })),
);
async function run({ layout, viewport }: (typeof jobs)[number]) {
  const page = await browser.newPage({ viewport });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (/\/public\/menus\/[^/]+$/.test(path)) return route.fulfill({ json: answer(layout) });
    if (/\/assets\//.test(path)) {
      await new Promise((done) => setTimeout(done, 150));
      return route.fulfill({ body: picture, contentType: 'image/png' });
    }
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND' } } });
  });
  await page.goto(`${origin}/menu/${'a'.repeat(32)}?lang=ar`);
  await page.locator('.at-home').waitFor();
  // Down the page, back up, and the same one twice.
  for (const at of [1, 4, 2, 2, 0, 3]) {
    const name = names[at]!;
    await page.locator('.mv-category-grid button', { hasText: name }).click();
    await page.locator('.menu-view:not(.at-home)').waitFor();
    await page.waitForTimeout(450);
    // What stands under the middle of the screen, or what the template marks as open.
    const seen = await page.evaluate(
      ([first, all]) => {
        const marked = document.querySelector(
          '.menu-view [aria-current="true"], .menu-view .mv-chips [aria-pressed="true"], .menu-view .mv-fold.open',
        );
        if (marked && (all as string[]).some((entry) => marked.textContent!.includes(entry)))
          return marked.textContent!.trim();
        const items = [...document.querySelectorAll('.menu-view strong, .menu-view h2')].filter(
          (element) => {
            const box = element.getBoundingClientRect();
            return box.height && box.top >= 0 && box.bottom <= innerHeight;
          },
        );
        return (
          items.find((element) =>
            (all as string[]).some((entry) => element.textContent!.includes(entry)),
          )?.textContent ?? 'nothing of ' + first
        );
      },
      [name, names] as const,
    );
    const visible = await page
      .locator('.menu-view', { hasText: name })
      .getByText(name, { exact: false })
      .evaluateAll((list) =>
        list.some((element) => {
          const box = element.getBoundingClientRect();
          return box.height > 0 && box.top < innerHeight && box.bottom > 0;
        }),
      );
    opened++;
    if (!seen.includes(name) || !visible)
      wrong.push(`${layout} at ${viewport.width}: tapped «${name}», got «${seen}»`);
    await page.locator('.mv-home-button').click();
    await page.locator('.at-home').waitFor();
  }
  await page.close();
}
try {
  await Promise.all(
    [0, 1, 2].map(async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) await run(job);
    }),
  );
  assert.deepEqual(wrong, []);
  console.log(`PASS ${opened} sections opened from the first page, each on its own items`);
} finally {
  await browser.close();
  await server.close();
}
