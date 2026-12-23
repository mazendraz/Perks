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
  /** Join page: background around the card, and the card's own face (the shop's surface color). */
  page: string;
  card: string;
  /** Join page: the reward band and main button. The shop color, or a slightly deeper shade of it
      when that is all white text needs to read on it. */
  band: string;
  bandInk: string;
  /** Join page: headings and body text, from the shop's second color (at least 7:1). */
  title: string;
  /** Join page: quieter text in the same color (at least 4.5:1). */
  quiet: string;
  /** Join page: the shop color as text on `card`, `page` and white (at least 4.5:1). */
  strong: string;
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

/** Same hue and saturation, darker: a shop's red stays red instead of turning brown. */
function shade(hex: string, light: number) {
  const [r, g, b] = channels(hex)!.map((n) => n / 255) as [number, number, number],
    max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min;
  let l = (max + min) / 2;
  const h = !d
    ? 0
    : max === r
      ? ((g - b) / d + 6) % 6
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  l *= light;
  const c = s * Math.min(l, 1 - l);
  return toHex(
    [0, 8, 4].map((n) => {
      const k = (n + h * 2) % 12;
      return 255 * (l - c * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
    }) as [number, number, number],
  );
}

/** Darken `color` in its own hue until it reads on `background`. */
function deepen(color: string, background: string, ratio: number) {
  for (let step = 20; step > 0; step--) {
    const candidate = shade(color, step / 20);
    if (contrast(candidate, background) >= ratio) return candidate;
  }
  return '#000000';
}

export function shopPalette(colors: ShopColors): ShopPalette {
  const shop = channels(colors.primary) ? toHex(channels(colors.primary)!) : DARK;
  const accent = channels(colors.accent) ? toHex(channels(colors.accent)!) : shop;
  const paper = mix(BASE_PAPER, shop, 0.07);
  // The shop's own surface color when it is a light tint; a wash of the shop color when it is
  // plain white (or too dark to be a page).
  const surface = channels(colors.surface) ? toHex(channels(colors.surface)!) : LIGHT;
  const card =
    luminance(surface) >= 0.8 && Math.min(...channels(surface)!) < 253
      ? surface
      : mix(LIGHT, shop, 0.07);
  const whiteText = contrast(shop, LIGHT) >= 3;
  const band = whiteText ? deepen(shop, LIGHT, 4.5) : shop;
  // A pale second color cannot be text: the shop color takes its place.
  const title = deepen(contrast(accent, card) >= 4.5 ? accent : shop, card, 7);
  let quiet = title;
  for (let step = 7; step > 0; step--) {
    quiet = mix(title, card, step / 20);
    if (contrast(quiet, card) >= 4.5) break;
  }
  return {
    shop,
    ink: inkOn(shop),
    accent,
    accentInk: inkOn(accent),
    text: readable(shop, paper, 4.5),
    paper,
    page: mix(card, LIGHT, 0.35),
    card,
    band,
    bandInk: whiteText ? LIGHT : DARK,
    title,
    quiet,
    strong: deepen(shop, card, 4.5),
  };
}
