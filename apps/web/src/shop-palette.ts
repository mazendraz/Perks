/**
 * A shop's three saved colors turned into what the customer screens need: the shop color, text
 * that stays readable on it, and a version of it dark enough to be text on a light page.
 * Shops pick any color (pale yellow, black), so readability is worked out here, not assumed.
 */
export interface ShopColors {
  primary: string;
  accent: string;
  surface: string;
}
export interface ShopPalette {
  shop: string;
  /** Text and icons on a `shop` background. */
  ink: string;
  accent: string;
  /** Text and icons on an `accent` background. */
  accentInk: string;
  /** The shop color as text or a border on the page (at least 4.5:1 on `paper`). */
  text: string;
  /** Page background: white with a light wash of the shop color. */
  paper: string;
}

const DARK = '#181B38';
const LIGHT = '#FFFFFF';
const BASE_PAPER = '#FBFBF9';

function channels(hex: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const value = parseInt(match[1]!, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}
function toHex([r, g, b]: [number, number, number]) {
  return (
    '#' +
    [r, g, b]
      .map((n) =>
        Math.round(Math.min(255, Math.max(0, n)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
      .toUpperCase()
  );
}
/** `amount` (0..1) of `top` over `base`, in sRGB. */
export function mix(base: string, top: string, amount: number) {
  const a = channels(base)!,
    b = channels(top)!;
  return toHex([0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * amount) as [number, number, number]);
}
function luminance(hex: string) {
  const [r, g, b] = channels(hex)!.map((n) => {
    const c = n / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}
function inkOn(background: string) {
  return contrast(background, LIGHT) >= contrast(background, DARK) ? LIGHT : DARK;
}
/** Darken `color` toward ink until it reads on `background`. */
function readable(color: string, background: string, ratio: number) {
  for (let step = 0; step <= 10; step++) {
    const candidate = mix(color, DARK, step / 10);
    if (contrast(candidate, background) >= ratio) return candidate;
  }
  return DARK;
}

export function shopPalette(colors: ShopColors): ShopPalette {
  const shop = channels(colors.primary) ? toHex(channels(colors.primary)!) : DARK;
  const accent = channels(colors.accent) ? toHex(channels(colors.accent)!) : shop;
  const paper = mix(BASE_PAPER, shop, 0.07);
  return {
    shop,
    ink: inkOn(shop),
    accent,
    accentInk: inkOn(accent),
    text: readable(shop, paper, 4.5),
    paper,
  };
}
