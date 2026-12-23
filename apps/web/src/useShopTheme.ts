import { useLayoutEffect } from 'react';
import { shopPalette, type ShopColors } from './shop-palette.js';
import './shop-theme.css';

const VARS = {
  shop: '--shop',
  ink: '--shop-ink',
  accent: '--shop-accent',
  accentInk: '--shop-accent-ink',
  text: '--shop-text',
  paper: '--shop-paper',
  page: '--shop-page',
  card: '--shop-card',
  band: '--shop-band',
  bandInk: '--shop-band-ink',
  title: '--shop-title',
  quiet: '--shop-quiet',
  strong: '--shop-strong',
} as const;

let owner = 0;
let defaultMeta: string | undefined;

/**
 * While a shop's page or card is open, the whole screen (page, top bar, browser bar) wears that
 * shop's colors instead of Perks'. The first shop appears at once; switching to another card's
 * shop fades from one to the next. `page` is the palette color behind the page's header, which
 * the browser bar continues.
 */
export function useShopTheme(
  colors: ShopColors | null | undefined,
  page: 'paper' | 'page' = 'paper',
) {
  const key = colors ? [colors.primary, colors.accent, colors.surface].join() : '';
  useLayoutEffect(() => {
    if (!colors) return;
    const root = document.documentElement,
      palette = shopPalette(colors),
      meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]'),
      token = ++owner;
    if (root.dataset.shopTheme === undefined) {
      defaultMeta = meta?.content;
      root.dataset.shopTheme = '';
      // Fades only between shops, never from Perks' colors into the first one.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (owner === token && root.dataset.shopTheme === '') root.dataset.shopTheme = 'live';
        }),
      );
    }
    for (const [name, variable] of Object.entries(VARS))
      root.style.setProperty(variable, palette[name as keyof typeof VARS]);
    if (meta) meta.content = palette[page];
    return () => {
      // A next card's colors replace these in the same render: only clear when none follow.
      queueMicrotask(() => {
        if (owner !== token) return;
        owner++;
        delete root.dataset.shopTheme;
        for (const variable of Object.values(VARS)) root.style.removeProperty(variable);
        if (meta && defaultMeta !== undefined) meta.content = defaultMeta;
      });
    };
  }, [key, page]);
}
