import { useState } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type { MenuItem } from '../../../../../packages/contracts/src/merchant-menu.js';
import { formatPrice } from '../merchant-menu-format.js';
import { tagNames } from './CustomerList.js';

/** `small` is enough for a list; the full picture is for covers and the open item. */
export type ImageUrl = (id: string, small?: boolean) => string;

export const pictured = (item: MenuItem) => !!(item.cutout || item.image);
/** Sizes or extras to choose: the item opens first instead of going straight into the list. */
export const hasChoices = (item: MenuItem) => !!(item.sizes?.length || item.extras?.length);

/**
 * Whether a photo was taken on a plain white (or near white) background, like a studio shot:
 * then the white can drop away and the product sits on the menu's own colors, as a cutout does.
 * Only on a light page; a picture from another address can't be read and counts as a photo.
 */
const plainCache = new Map<string, number>();
/** 0 for a photo; for a studio shot, how much to brighten it so its off-white turns pure white. */
function plainBackground(image: HTMLImageElement) {
  if (image.closest('.dark-page, .mv-story')) return 0;
  const known = plainCache.get(image.currentSrc);
  if (known !== undefined) return known;
  let plain = 0;
  try {
    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (context) {
      context.drawImage(image, 0, 0, size, size);
      const { data } = context.getImageData(0, 0, size, size);
      let light = 0;
      let ring = 0;
      let sum = 0;
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          if (x > 1 && y > 1 && x < size - 2 && y < size - 2) continue;
          const at = (y * size + x) * 4;
          const [r, g, b] = [data[at]!, data[at + 1]!, data[at + 2]!];
          ring++;
          if (Math.min(r, g, b) > 222 && Math.max(r, g, b) - Math.min(r, g, b) < 22) {
            light++;
            sum += Math.min(r, g, b);
          }
        }
      if (light / ring > 0.9) plain = Math.min(1.15, 255 / (sum / light));
    }
  } catch {
    plain = 0;
  }
  plainCache.set(image.currentSrc, plain);
  return plain;
}

/** The product alone on a shape, its photo cut to that shape, or (no picture) the price itself. */
export function Picture({
  item,
  imageUrl,
  large,
}: {
  item: MenuItem;
  imageUrl: ImageUrl;
  large?: boolean;
}) {
  const [tall, setTall] = useState(false);
  const [plain, setPlain] = useState(0);
  if (item.cutout)
    return (
      <span className={'mv-cutout' + (tall ? ' tall' : '')}>
        <img
          src={imageUrl(item.cutout, !large)}
          alt=""
          loading="lazy"
          onLoad={({ currentTarget: { naturalHeight, naturalWidth } }) =>
            setTall(naturalHeight > naturalWidth * 1.12)
          }
        />
      </span>
    );
  return item.image ? (
    <img
      className={'mv-photo' + (plain ? ' plain' : '')}
      style={plain ? { filter: `brightness(${plain.toFixed(3)})` } : undefined}
      src={imageUrl(item.image, !large)}
      alt=""
      loading="lazy"
      onLoad={({ currentTarget }) => setPlain(plainBackground(currentTarget))}
    />
  ) : null;
}

export function Price({ item, lang }: { item: MenuItem; lang: Language }) {
  return (
    <span className="mv-price">
      {!!item.sizes?.length && <small>{lang === 'ar' ? 'من ' : 'from '}</small>}
      <bdi>{formatPrice(item.price, lang)}</bdi>
    </span>
  );
}

export function Marks({ item, lang }: { item: MenuItem; lang: Language }) {
  const marks = item.available
    ? (item.tags ?? []).slice(0, 2).map((tag) => tagNames[tag][lang])
    : [lang === 'ar' ? 'خلص دلوقتي' : 'Sold out'];
  return marks.length ? <small className="mv-marks">{marks.join(' · ')}</small> : null;
}
