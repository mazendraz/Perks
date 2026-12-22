/**
 * Pictures are prepared in the browser before upload: any reasonable image is accepted and
 * made small here (a 6 MB phone photo, a 5000×5000 logo, an SVG), so the server only ever
 * receives a modest PNG or JPEG. Everything uses canvas and data URLs (the CSP allows no blob:).
 */
export type ImageProblemReason = 'not-image' | 'heic' | 'unreadable' | 'too-big';
export class ImageProblem extends Error {
  constructor(readonly reason: ImageProblemReason) {
    super(reason);
  }
}

export function imageProblemText(reason: ImageProblemReason, ar: boolean) {
  return {
    'not-image': ar
      ? 'الملف ده مش صورة. اختار صورة JPG أو PNG أو WebP أو SVG.'
      : 'That file is not a picture. Choose a JPG, PNG, WebP or SVG image.',
    heic: ar
      ? 'المتصفح ده مش بيفتح صور HEIC بتاعة الآيفون. ارفعها من الآيفون نفسه، أو حوّلها JPG الأول.'
      : 'This browser can’t open iPhone HEIC photos. Upload it from the iPhone itself, or convert it to JPG first.',
    unreadable: ar
      ? 'مش قادرين نفتح الصورة دي، ممكن تكون بايظة. جرّب صورة تانية.'
      : 'We couldn’t open this picture; it may be damaged. Try another one.',
    'too-big': ar
      ? 'الصورة كبيرة أوي حتى بعد ما صغّرناها. جرّب صورة أبسط.'
      : 'The picture is still too large after shrinking it. Try a simpler one.',
  }[reason];
}

export type DecodedImage = { source: CanvasImageSource; width: number; height: number };

const readAs = (file: Blob, how: 'text' | 'dataURL') =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    if (how === 'text') reader.readAsText(file);
    else reader.readAsDataURL(file);
  });
const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('decode'));
    image.src = src;
  });

/** The drawing size an SVG wants, from width/height or its viewBox; 1024 on the long side. */
function svgSize(text: string): [number, number] {
  const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  const viewBox = (root.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  const width = parseFloat(root.getAttribute('width') ?? '') || viewBox[2] || 1;
  const height = parseFloat(root.getAttribute('height') ?? '') || viewBox[3] || 1;
  const scale = 1024 / Math.max(width, height);
  return [Math.round(width * scale), Math.round(height * scale)];
}

/** Very large originals are shrunk once, so later drawing stays fast and memory stays sane. */
function limit(image: DecodedImage, maxSide = 3000): DecodedImage {
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  if (scale === 1) return image;
  const canvas = draw(image, {
    width: Math.round(image.width * scale),
    height: Math.round(image.height * scale),
  });
  return { source: canvas, width: canvas.width, height: canvas.height };
}

export async function decodeImage(file: File): Promise<DecodedImage> {
  const type = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  const heic = /hei[cf]/.test(type) || /\.hei[cf]$/.test(name);
  const svg = type === 'image/svg+xml' || name.endsWith('.svg');
  if (!svg && !heic && type && !type.startsWith('image/')) throw new ImageProblem('not-image');
  if (svg) {
    // Drawn by the browser as an <img>: an SVG there can't run scripts or load other files.
    const text = await readAs(file, 'text');
    if (!/<svg[\s>]/i.test(text)) throw new ImageProblem('not-image');
    try {
      const image = await loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text));
      // A vector has no real pixel size (the browser may report 300×150): draw it once, whole,
      // at the size it asks for, and work from those pixels.
      const [width, height] = svgSize(text);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d')!.drawImage(image, 0, 0, width, height);
      return { source: canvas, width, height };
    } catch {
      throw new ImageProblem('unreadable');
    }
  }
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return limit({ source: bitmap, width: bitmap.width, height: bitmap.height });
  } catch {
    try {
      const image = await loadImage(await readAs(file, 'dataURL'));
      return limit({ source: image, width: image.naturalWidth, height: image.naturalHeight });
    } catch {
      throw new ImageProblem(heic ? 'heic' : 'unreadable');
    }
  }
}

export type Crop = { sx: number; sy: number; sw: number; sh: number };
/**
 * The part of a width×height picture shown in a frame of `aspect` (width / height):
 * `x`/`y` (0–1) say where the frame sits, `zoom` (≥ 1) how far it is zoomed in.
 */
export function cropRect(
  width: number,
  height: number,
  aspect: number,
  x = 0.5,
  y = 0.5,
  zoom = 1,
): Crop {
  let sw = width / height > aspect ? height * aspect : width;
  let sh = sw / aspect;
  sw /= Math.max(1, zoom);
  sh /= Math.max(1, zoom);
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  return { sx: (width - sw) * clamp(x), sy: (height - sh) * clamp(y), sw, sh };
}

export function draw(
  image: DecodedImage,
  {
    width,
    height,
    crop,
    background,
  }: { width: number; height: number; crop?: Crop; background?: string },
) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingQuality = 'high';
  const { sx, sy, sw, sh } = crop ?? { sx: 0, sy: 0, sw: image.width, sh: image.height };
  context.drawImage(image.source, sx, sy, sw, sh, 0, 0, width, height);
  return canvas;
}

const base64Of = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  canvas.toDataURL(type, quality).split(',')[1] ?? '';
// What the server accepts: 2,000,000 bytes of picture; base64 is 4/3 of that, with room to spare.
const maxBase64 = 2_660_000;

/** A logo as PNG (transparency kept), at most 1024px, shrunk further until it fits. */
export function logoBase64(image: DecodedImage) {
  for (const side of [1024, 800, 600, 400]) {
    const scale = Math.min(1, side / Math.max(image.width, image.height));
    const data = base64Of(
      draw(image, {
        width: Math.max(1, Math.round(image.width * scale)),
        height: Math.max(1, Math.round(image.height * scale)),
      }),
      'image/png',
    );
    if (data.length <= maxBase64) return data;
  }
  throw new ImageProblem('too-big');
}

/** A cropped photo as JPEG, `longSide` pixels on its long side. */
export function photoBase64(image: DecodedImage, crop: Crop, longSide = 1200) {
  const aspect = crop.sw / crop.sh;
  const width = Math.round(aspect >= 1 ? longSide : longSide * aspect);
  const height = Math.round(aspect >= 1 ? longSide / aspect : longSide);
  for (const quality of [0.86, 0.75, 0.6]) {
    const data = base64Of(
      draw(image, { width, height, crop, background: '#ffffff' }),
      'image/jpeg',
      quality,
    );
    if (data.length <= maxBase64) return data;
  }
  throw new ImageProblem('too-big');
}

/** A small copy of the pixels, to suggest colors from a logo. */
export function samplePixels(image: DecodedImage) {
  const canvas = draw(image, { width: 48, height: 48 });
  return canvas.getContext('2d')!.getImageData(0, 0, 48, 48).data;
}

/** Reads, decodes and turns any reasonable logo into upload-ready PNG base64. */
export async function prepareLogo(file: File) {
  const image = await decodeImage(file);
  return { base64: logoBase64(image), pixels: samplePixels(image) };
}

/** A transfer screenshot as JPEG: readable, whole, and always small enough to upload. */
export async function prepareReceipt(file: File) {
  const image = await decodeImage(file);
  const whole = { sx: 0, sy: 0, sw: image.width, sh: image.height };
  return photoBase64(image, whole, Math.min(2000, Math.max(image.width, image.height)));
}
