import type { CSSProperties } from 'react';
import { brandFontInfo, type BrandFont } from '../../../../../packages/contracts/src/branding.js';
import type {
  MenuBrand,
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

/** CSS variables for a menu, with every text color checked against what it sits on. */
export function menuThemeStyle({ primary, accent, surface, font }: MenuLook): CSSProperties {
  const text = readableOn(surface);
  const darkPage = text === '#ffffff';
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
    '--m-accent-ink': legibleOn(accent, card, 3),
    '--m-tint': mix(surface, accent, darkPage ? 0.22 : 0.16),
    '--m-font-heading': fallback(font, brandFontInfo[font].heading),
    '--m-font-body': fallback(font, brandFontInfo[font].body),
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
