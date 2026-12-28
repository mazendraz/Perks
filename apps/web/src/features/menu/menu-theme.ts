import type { CSSProperties } from 'react';
import {
  brandFontInfo,
  type BrandFont,
} from '../../../../../packages/contracts/src/brand-fonts.js';
import type {
  MenuBrand,
  MenuCharacter,
  MenuLook as MenuLookSettings,
  MerchantMenu,
} from '../../../../../packages/contracts/src/merchant-menu.js';

type Rgb = [number, number, number];
const ink = '#181b38';

export function hexToRgb(hex: string): Rgb {
  const value = /^#?([0-9a-f]{6})$/i.exec(hex.trim())?.[1] ?? '181b38';
  return [0, 2, 4].map((at) => parseInt(value.slice(at, at + 2), 16)) as Rgb;
}
export function rgbToHex([r, g, b]: Rgb) {
  return (
    '#' +
    [r, g, b]
      .map((part) =>
        Math.round(Math.min(255, Math.max(0, part)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(hex: string) {
  const [r, g, b] = hexToRgb(hex).map((part) => {
    const c = part / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG contrast ratio between two colors, 1 to 21. */
export function contrast(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}
/** `a` moved towards `b` by `amount` (0 = a, 1 = b). */
export function mix(a: string, b: string, amount: number) {
  const [x, y] = [hexToRgb(a), hexToRgb(b)];
  return rgbToHex(x.map((part, index) => part + (y[index]! - part) * amount) as Rgb);
}
/** White or ink, whichever reads better on this background. */
export function readableOn(background: string) {
  return contrast(background, '#ffffff') >= contrast(background, ink) ? '#ffffff' : ink;
}
/**
 * The color itself when it reads on the background, otherwise the closest darker (or lighter)
 * shade that does: a light gold price on a cream page becomes a deeper gold, not invisible.
 */
export function legibleOn(color: string, background: string, ratio = 4.5) {
  if (contrast(color, background) >= ratio) return color;
  const towards = readableOn(background) === '#ffffff' ? '#ffffff' : '#000000';
  for (let step = 1; step <= 20; step++) {
    const candidate = mix(color, towards, step / 20);
    if (contrast(candidate, background) >= ratio) return candidate;
  }
  return readableOn(background);
}

export type MenuLook = { primary: string; accent: string; surface: string; font: BrandFont };
/** The colors and font a menu shows: its own theme if the owner set one, else the shop identity. */
export const menuLook = (menu: MerchantMenu, brand: MenuBrand): MenuLook =>
  menu.theme ?? {
    primary: brand.primary,
    accent: brand.accent,
    surface: brand.surface,
    font: brand.font,
  };

const fallback = (font: BrandFont, family: string) =>
  `'${family}', ${brandFontInfo[font].mood === 'classic' ? "'GE SS Arabic', Georgia, serif" : "'GE SS Arabic', system-ui, sans-serif"}`;

/** The menu styles. Menus made before them show the closest one. */
export const menuStyles = [
  'photo',
  'price',
  'picks',
  'carousel',
  'accordion',
  'build',
  'stories',
  'sidebar',
  'explore',
  'swipe',
] as const;
export type MenuStyle = (typeof menuStyles)[number];
export const menuStyle = (layout: MerchantMenu['layout']): MenuStyle =>
  layout === 'grid' ? 'photo' : layout === 'list' || layout === 'editorial' ? 'picks' : layout;
/** The first three styles share one page; the others each lay the menu out their own way. */
export const classicStyle = (style: MenuStyle): style is 'photo' | 'price' | 'picks' =>
  style === 'photo' || style === 'price' || style === 'picks';

/** A book serif for names, a clean sans for the rest; Arabic in IBM Plex Sans Arabic. */
const modern = {
  heading: "'Menu Newsreader', 'Menu Plex', Georgia, serif",
  body: "'Menu Figtree', 'Menu Plex', system-ui, sans-serif",
};
/** The templates led by one large picture: Arabic names in El Messiri, drawn for headlines. */
const display = {
  heading: "'Menu Newsreader', 'Menu El Messiri', Georgia, serif",
  body: "'Menu Figtree', 'Menu Plex', system-ui, sans-serif",
};
/** Lettering drawn for each style; Arabic letters come from the second family. */
const lettering: Record<MenuStyle, { heading: string; body: string }> = {
  photo: modern,
  // The printed menu: Arabic names in Amiri, a naskh drawn for books. Small text stays in the sans.
  price: {
    heading: "'Menu Newsreader', 'Menu Amiri', Georgia, serif",
    body: "'Menu Figtree', 'Menu Plex', system-ui, sans-serif",
  },
  picks: display,
  carousel: modern,
  accordion: modern,
  build: modern,
  stories: display,
  sidebar: modern,
  explore: modern,
  swipe: modern,
};

/** Lettering that comes with the menu's personality, over the template's own. */
const characterLettering: Record<MenuCharacter, { heading: string; body: string }> = {
  clean: {
    heading: "'Menu Figtree', 'Menu Plex', system-ui, sans-serif",
    body: "'Menu Figtree', 'Menu Plex', system-ui, sans-serif",
  },
  warm: display,
  classic: {
    heading: "'Menu Newsreader', 'Menu Amiri', Georgia, serif",
    body: "'Menu Figtree', 'Menu Plex', system-ui, sans-serif",
  },
  bold: {
    heading: "'Menu Lalezar', 'Menu Cairo', system-ui, sans-serif",
    body: "'Menu Cairo', system-ui, sans-serif",
  },
  playful: {
    heading: "'Menu Baloo', system-ui, sans-serif",
    body: "'Menu Baloo', system-ui, sans-serif",
  },
};

/** `color`, darkened only as far as white text needs. */
function under(color: string, ratio: number) {
  for (let step = 0; step < 20; step++) {
    const candidate = mix(color, '#14100c', step / 20);
    if (contrast(candidate, '#ffffff') >= ratio) return candidate;
  }
  return '#14100c';
}

/** Four soft colors from the shop's two, each light (or dark) enough for the page's text. */
function pastels(primary: string, accent: string, surface: string, text: string, dark: boolean) {
  const bases = [primary, accent, mix(primary, accent, 0.5), mix(accent, surface, 0.4)];
  const panels = bases.map((base) => {
    let panel = dark ? mix(surface, base, 0.32) : mix(base, '#ffffff', 0.8);
    for (let step = 1; contrast(panel, text) < 7 && step <= 10; step++)
      panel = mix(panel, dark ? '#000000' : '#ffffff', step / 10);
    return panel;
  });
  // Large names on the panels: the shop color, moved until it shows on every one of them.
  const ink = panels.reduce((color, panel) => legibleOn(color, panel, 3), primary);
  return {
    ...Object.fromEntries(panels.map((panel, at) => ['--m-pastel-' + (at + 1), panel])),
    '--m-pastel-ink': ink,
  };
}

/** CSS variables for a menu, with every text color checked against what it sits on. */
export function menuThemeStyle(
  { primary, accent, surface, font }: MenuLook,
  style?: MenuStyle,
  character?: MenuCharacter,
): CSSProperties {
  const darkPage = readableOn(surface) === '#ffffff';
  // Text carries a little of the shop color, as ink on a printed menu would.
  const tinted = mix(primary, '#12100a', 0.5);
  const text = darkPage ? '#ffffff' : contrast(tinted, surface) >= 8 ? tinted : ink;
  // Colored shapes: the shop color itself, moved only if it would vanish into the page or
  // leave its own text hard to read.
  const seen = legibleOn(primary, surface, 1.7);
  const band = contrast(seen, readableOn(seen)) >= 4.5 ? seen : under(seen, 4.5);
  // The corner under the logo is the page itself, or white when the page is too dark for one.
  const paper = contrast(surface, ink) >= 8 ? surface : '#fffdf8';
  const set = character ? characterLettering[character] : style && lettering[style];
  const card = darkPage ? mix(surface, '#ffffff', 0.07) : mix(surface, '#ffffff', 0.65);
  return {
    '--m-primary': primary,
    '--m-on-primary': readableOn(primary),
    '--m-accent': accent,
    '--m-on-accent': readableOn(accent),
    '--m-surface': surface,
    '--m-card': card,
    '--m-text': text,
    '--m-muted': legibleOn(mix(text, surface, 0.32), card),
    '--m-line': mix(surface, text, 0.14),
    '--m-heading-ink': legibleOn(primary, surface, 3),
    '--m-accent-ink': legibleOn(accent, card),
    '--m-ink': legibleOn(primary, darkPage ? card : surface, 6),
    '--m-band': band,
    '--m-on-band': readableOn(band),
    // The colored top of the first page. On a dark page it is a lighter shade of the page itself:
    // a pale shop color would glare there.
    '--m-hero': darkPage ? mix(surface, '#ffffff', 0.08) : band,
    '--m-on-hero': darkPage ? legibleOn(primary, mix(surface, '#ffffff', 0.08)) : readableOn(band),
    // Under white text and a lit picture (Stories, the House Picks scene).
    '--m-cover': under(darkPage ? surface : primary, 7),
    '--m-paper': paper,
    '--m-on-paper': legibleOn(primary, paper, 6),
    '--m-blob-1': mix(primary, surface, darkPage ? 0.4 : 0.84),
    '--m-blob-2': mix(accent, surface, 0.5),
    '--m-on-blob-1': readableOn(mix(primary, surface, darkPage ? 0.4 : 0.84)),
    '--m-on-blob-2': readableOn(mix(accent, surface, 0.5)),
    '--m-price-ink': legibleOn(mix(text, surface, 0.12), card),
    // The quiet surface behind products and icons: the page with a little of the shop's main color.
    // Never the accent: a bright one would color the whole menu instead of marking a few things.
    '--m-tint': mix(surface, darkPage ? '#ffffff' : band, darkPage ? 0.1 : 0.045),
    // A picture's own card where it stands on the colored top.
    '--m-raised': darkPage ? mix(surface, '#ffffff', 0.14) : mix(surface, '#ffffff', 0.85),
    // Soft panels that take turns (accordion sections, sidebar cards). Text on them is --m-text.
    ...pastels(primary, accent, surface, text, darkPage),
    '--m-font-heading': set?.heading ?? fallback(font, brandFontInfo[font].heading),
    '--m-font-body': set?.body ?? fallback(font, brandFontInfo[font].body),
  } as CSSProperties;
}

/**
 * Three colors suggested from a logo's pixels (RGBA): the main color, a second one that
 * stands apart from it, and a light page color tinted by the main one.
 */
export function paletteFromPixels(pixels: Uint8ClampedArray): [string, string, string] {
  const buckets = new Map<number, { count: number; sum: Rgb }>();
  for (let at = 0; at + 3 < pixels.length; at += 4) {
    if (pixels[at + 3]! < 160) continue;
    const [r, g, b] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key) ?? { count: 0, sum: [0, 0, 0] };
    bucket.count++;
    bucket.sum = [bucket.sum[0] + r, bucket.sum[1] + g, bucket.sum[2] + b];
    buckets.set(key, bucket);
  }
  const colors = [...buckets.values()]
    .map(({ count, sum }) => ({
      count,
      hex: rgbToHex(sum.map((part) => part / count) as Rgb),
    }))
    .sort((a, b) => b.count - a.count);
  const saturation = (hex: string) => {
    const [r, g, b] = hexToRgb(hex);
    const max = Math.max(r, g, b);
    return max ? (max - Math.min(r, g, b)) / max : 0;
  };
  const distance = (a: string, b: string) => {
    const [x, y] = [hexToRgb(a), hexToRgb(b)];
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
  };
  // A logo's background is usually white: the brand color is the most common one that isn't.
  const primary = colors.find((color) => luminance(color.hex) < 0.8)?.hex ?? ink;
  const accent =
    colors
      .filter((color) => distance(color.hex, primary) > 90 && luminance(color.hex) < 0.9)
      .sort(
        (a, b) => b.count * (0.35 + saturation(b.hex)) - a.count * (0.35 + saturation(a.hex)),
      )[0]?.hex ??
    (luminance(primary) < 0.3 ? mix(primary, '#ffffff', 0.55) : mix(primary, '#000000', 0.45));
  return [primary, accent, mix(primary, '#ffffff', 0.93)];
}

/** The layout choices of a menu as CSS variables: corners, spacing and the photo frame shape. */
export function lookStyle(look: MenuLookSettings = {}): CSSProperties {
  const radius = { sharp: [6, 4, 3], soft: [18, 14, 10], round: [28, 22, 16] }[
    look.radius ?? 'soft'
  ];
  const compact = look.density === 'compact';
  return {
    '--m-r-lg': radius[0] + 'px',
    '--m-r-md': radius[1] + 'px',
    '--m-r-sm': radius[2] + 'px',
    '--m-gap': compact ? '10px' : '14px',
    '--m-pad': compact ? '12px' : '16px',
    '--m-ratio': { square: '1 / 1', portrait: '4 / 5', landscape: '4 / 3' }[look.ratio ?? 'square'],
  } as CSSProperties;
}

/**
 * How each template draws the menu's first page, so the template an owner picks is what customers
 * see from the first screen: how the best sellers are laid out, and how the sections are.
 */
export const homeDesigns: Record<
  MenuStyle,
  {
    best: 'grid' | 'lines' | 'feature' | 'spin' | 'row' | 'poster' | 'cards' | 'shelf' | 'deck';
    sections: 'tiles' | 'index' | 'circles' | 'strip' | 'folds' | 'steps' | 'rail';
    /** What a section shows beside its name, until the owner chooses. */
    pictures: NonNullable<MenuLookSettings['categories']>;
  }
> = {
  photo: { best: 'grid', sections: 'tiles', pictures: 'photos' },
  price: { best: 'lines', sections: 'index', pictures: 'text' },
  picks: { best: 'feature', sections: 'circles', pictures: 'photos' },
  carousel: { best: 'spin', sections: 'strip', pictures: 'photos' },
  accordion: { best: 'row', sections: 'folds', pictures: 'photos' },
  build: { best: 'row', sections: 'steps', pictures: 'icons' },
  stories: { best: 'poster', sections: 'circles', pictures: 'photos' },
  sidebar: { best: 'cards', sections: 'rail', pictures: 'icons' },
  explore: { best: 'shelf', sections: 'circles', pictures: 'photos' },
  swipe: { best: 'deck', sections: 'strip', pictures: 'photos' },
};

/**
 * Ready-made starting points: colors, font and layout that go together. What the menu opens on
 * is the owner's own choice, so no preset changes it.
 */
export const menuPresets: {
  id: string;
  name: { ar: string; en: string };
  theme: MenuLook | null;
  look: MenuLookSettings;
}[] = [
  {
    id: 'cafe',
    name: { ar: 'كافيه دافي', en: 'Warm café' },
    theme: { primary: '#382319', accent: '#896B55', surface: '#FAF7F0', font: 'plex' },
    look: { radius: 'soft', density: 'comfortable', ratio: 'square', hero: 'tall' },
  },
  {
    id: 'espresso',
    name: { ar: 'إسبريسو غامق', en: 'Dark espresso' },
    theme: { primary: '#E7D8C5', accent: '#C9A27E', surface: '#261812', font: 'plex' },
    look: {
      radius: 'soft',
      density: 'comfortable',
      ratio: 'portrait',
      hero: 'compact',
    },
  },
  {
    id: 'clean',
    name: { ar: 'أبيض بسيط', en: 'Clean white' },
    theme: { primary: '#1F1F1F', accent: '#B08D57', surface: '#FFFFFF', font: 'plex' },
    look: {
      radius: 'sharp',
      density: 'compact',
      ratio: 'square',
      hero: 'compact',
    },
  },
  {
    id: 'garden',
    name: { ar: 'أخضر هادي', en: 'Garden green' },
    theme: { primary: '#2F4A32', accent: '#C9A96E', surface: '#F4F1E8', font: 'plex' },
    look: {
      radius: 'round',
      density: 'comfortable',
      ratio: 'landscape',
      hero: 'tall',
    },
  },
  {
    id: 'brand',
    name: { ar: 'هوية المحل', en: 'Shop identity' },
    theme: null,
    look: {},
  },
];
