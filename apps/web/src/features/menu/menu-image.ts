/**
 * Reading a product photo to decide how to show it. Pure functions over pixels, so they can be
 * tested without a browser; the menu runs them on a 32×32 copy of each photo.
 */

const hex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((part) => Math.round(part).toString(16).padStart(2, '0')).join('');

/**
 * The background of a photo when it is one even color around the edges (a studio shot on white,
 * cream or a colored paper), else null (a photograph with a table, a room, a street).
 * `pixels` is RGBA, `size` × `size`.
 */
export function photoSurface(pixels: ArrayLike<number>, size: number): string | null {
  const ring: [number, number, number][] = [];
  let edge = 0;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (x > 1 && y > 1 && x < size - 2 && y < size - 2) continue;
      const at = (y * size + x) * 4;
      edge++;
      if (pixels[at + 3]! < 200) continue;
      ring.push([pixels[at]!, pixels[at + 1]!, pixels[at + 2]!]);
    }
  // Mostly see-through edges: a cutout or a transparent logo, which has no background to match.
  if (ring.length < edge * 0.7) return null;
  const middle = [0, 1, 2].map((channel) => {
    const sorted = ring.map((pixel) => pixel[channel]!).sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)]!;
  }) as [number, number, number];
  const near = ring.filter(
    (pixel) => Math.hypot(pixel[0] - middle[0], pixel[1] - middle[1], pixel[2] - middle[2]) < 26,
  );
  if (near.length / ring.length < 0.86) return null;
  const mean = [0, 1, 2].map(
    (channel) => near.reduce((sum, pixel) => sum + pixel[channel]!, 0) / near.length,
  );
  return hex(mean[0]!, mean[1]!, mean[2]!);
}

const surfaces = new Map<string, string | null>();
/** The background of a loaded photo; null when it has a scene or can't be read. */
export function readSurface(image: HTMLImageElement): string | null {
  const key = image.currentSrc || image.src;
  const known = surfaces.get(key);
  if (known !== undefined) return known;
  let surface: string | null = null;
  try {
    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (context) {
      context.drawImage(image, 0, 0, size, size);
      surface = photoSurface(context.getImageData(0, 0, size, size).data, size);
    }
  } catch {
    // A picture from another address can't be read: it is shown as a photograph.
    surface = null;
  }
  surfaces.set(key, surface);
  return surface;
}

/**
 * Whether a product was cut off by the edge of its own photo (half a cup handle, a glass with no
 * bottom). A cutout is trimmed to its product, whose real outline ends in soft, half see-through
 * pixels; a solid run along an edge is where the photo ended. `edges` holds the alpha (0-255)
 * along each side.
 */
export const sawnOff = (edges: ArrayLike<number>[]) =>
  edges.some((edge) => {
    let run = 0;
    let longest = 0;
    for (let at = 0; at < edge.length; at++) {
      run = edge[at]! > 200 ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    return longest >= edge.length * 0.08;
  });

const sawn = new Map<string, boolean>();
/** What was read from this cutout before, so a list never flashes from one picture to another. */
export const knownSawn = (url: string) =>
  sawn.get(url) ?? sawn.get(new URL(url, location.href).href);
export function readSawn(image: HTMLImageElement): boolean {
  const key = image.currentSrc || image.src;
  const known = sawn.get(key);
  if (known !== undefined) return known;
  let found = false;
  try {
    const { naturalWidth: w, naturalHeight: h } = image;
    const side = 64;
    const edge = (sx: number, sy: number, sw: number, sh: number) => {
      const canvas = document.createElement('canvas');
      const down = sh > sw;
      canvas.width = down ? 1 : side;
      canvas.height = down ? side : 1;
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      context.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      return Array.from({ length: side }, (_, at) => data[at * 4 + 3]!);
    };
    if (w > 8 && h > 8)
      found = sawnOff([
        edge(0, 0, 1, h),
        edge(w - 1, 0, 1, h),
        edge(0, 0, w, 1),
        edge(0, h - 1, w, 1),
      ]);
  } catch {
    // Can't be read: shown as it is.
  }
  sawn.set(key, found);
  return found;
}
