/**
 * What goes behind a shop's logo so no part of it disappears. Logos come in every shape: all white,
 * all black, white next to black, a sticker with a white rim. The picture itself is measured against
 * the shop's own colors, and the first one that shows the whole logo is used:
 *   1. the card as it is;
 *   2. a plate in one of the shop's colors;
 *   3. when no single color shows every part (white and black in one logo), the card stays and the
 *      parts that would disappear get a thin outline. The logo's own colors are never changed.
 */
export type Backing =
  { kind: 'card' } | { kind: 'plate'; color: string } | { kind: 'outline'; parts: Uint8Array };

/** Below this luminance contrast a part of the logo melts into the color behind it. */
const ON_CARD = 1.6;
const ON_PLATE = 2;
const SOLID = 128;

const linear = Array.from({ length: 256 }, (_, n) => {
  const c = n / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const luminance = (r: number, g: number, b: number) =>
  0.2126 * linear[r]! + 0.7152 * linear[g]! + 0.0722 * linear[b]!;

/** 1 for every pixel of a part that disappears on `color`, or null when the whole logo shows. */
export function hiddenParts(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  color: string,
  ratio: number,
): Uint8Array | null {
  const size = width * height,
    hex = parseInt(color.slice(1), 16),
    behind = luminance((hex >> 16) & 255, (hex >> 8) & 255, hex & 255) + 0.05;
  // 0 empty, 1 melts into the color, 2 shows on it.
  const kind = new Uint8Array(size);
  let solid = 0;
  for (let p = 0, i = 0; p < size; p++, i += 4) {
    if (data[i + 3]! < SOLID) continue;
    solid++;
    const own = luminance(data[i]!, data[i + 1]!, data[i + 2]!) + 0.05;
    kind[p] = Math.max(own, behind) / Math.min(own, behind) < ratio ? 1 : 2;
  }
  if (!solid) return null;
  // How far each pixel is from a part that shows: a white rim around a colored mark stays close to
  // it and may melt away, a white word does not.
  const far = new Uint16Array(size).fill(65535);
  for (let p = 0; p < size; p++) {
    if (kind[p] === 2) far[p] = 0;
    else {
      if (p % width) far[p] = Math.min(far[p]!, far[p - 1]! + 1);
      if (p >= width) far[p] = Math.min(far[p]!, far[p - width]! + 1);
    }
  }
  for (let p = size - 1; p >= 0; p--) {
    if (p % width < width - 1) far[p] = Math.min(far[p]!, far[p + 1]! + 1);
    if (p < size - width) far[p] = Math.min(far[p]!, far[p + width]! + 1);
  }
  const rim = Math.max(1, Math.round(Math.max(width, height) * 0.02)),
    speck = solid * 0.0015,
    parts = new Uint8Array(size),
    seen = new Uint8Array(size),
    queue = new Int32Array(size);
  let hidden = 0;
  for (let start = 0; start < size; start++) {
    if (kind[start] !== 1 || seen[start]) continue;
    let end = 0,
      deep = 0,
      open = false;
    queue[end++] = start;
    seen[start] = 1;
    for (let at = 0; at < end; at++) {
      const p = queue[at]!,
        x = p % width;
      if (far[p]! > rim) deep++;
      for (const n of [
        x ? p - 1 : -1,
        x < width - 1 ? p + 1 : -1,
        p >= width ? p - width : -1,
        p < size - width ? p + width : -1,
      ]) {
        // Touching the outside: white inside a colored badge is part of the badge and reads fine.
        if (n < 0 || !kind[n]) open = true;
        else if (kind[n] === 1 && !seen[n]) {
          seen[n] = 1;
          queue[end++] = n;
        }
      }
    }
    if (!open || deep <= speck) continue;
    hidden += deep;
    for (let at = 0; at < end; at++) parts[queue[at]!] = 1;
  }
  return hidden > solid * 0.01 ? parts : null;
}

/** `data` is a logo with an empty (transparent) background, cut to its bounds. */
export function logoBacking(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  card: string,
  plates: string[],
): Backing {
  const parts = hiddenParts(data, width, height, card, ON_CARD);
  if (!parts) return { kind: 'card' };
  const color = plates.find((plate) => !hiddenParts(data, width, height, plate, ON_PLATE));
  return color ? { kind: 'plate', color } : { kind: 'outline', parts };
}
