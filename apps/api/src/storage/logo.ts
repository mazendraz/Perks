import sharp from 'sharp';
import { AppError, requireCondition } from '../errors.js';

// The editor shrinks pictures before sending them, but a large original (a 5000×5000 logo, a
// 48-megapixel phone photo) must still be accepted here and made small, never refused for its size.
const maxInputPixels = 60_000_000;

async function decode(base64: string) {
  const input = Buffer.from(base64, 'base64');
  requireCondition(input.length <= 2_000_000, 'ASSET_TOO_LARGE', 422);
  const image = sharp(input, { limitInputPixels: maxInputPixels, failOn: 'warning' });
  requireCondition(
    ['png', 'jpeg', 'webp'].includes((await image.metadata()).format || ''),
    'UNSAFE_FILE',
    422,
  );
  return image;
}

export async function sanitizeLogo(base64: string) {
  try {
    const image = await decode(base64);
    const output = await image
      .rotate()
      .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer({ resolveWithObject: true });
    requireCondition(output.data.length <= 2_000_000, 'ASSET_TOO_LARGE', 422);
    return { bytes: output.data, width: output.info.width, height: output.info.height };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('UNSAFE_FILE', 422, false, { cause: error });
  }
}

/** A menu photo: re-encoded as WebP (no metadata, no location), at most 1200px on its long side. */
export async function sanitizePhoto(base64: string) {
  try {
    const image = await decode(base64);
    const output = await image
      .rotate()
      .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true });
    requireCondition(output.data.length <= 2_000_000, 'ASSET_TOO_LARGE', 422);
    return { bytes: output.data, width: output.info.width, height: output.info.height };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('UNSAFE_FILE', 422, false, { cause: error });
  }
}
