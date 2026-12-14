import { useState } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type { MenuItem } from '../../../../../packages/contracts/src/merchant-menu.js';
import { formatPrice } from '../../features/merchant-menu-format.js';
import { tagNames } from './CustomerList.js';

/** `small` is enough for a list; the full picture is for covers and the open item. */
export type ImageUrl = (id: string, small?: boolean) => string;

export const pictured = (item: MenuItem) => !!(item.cutout || item.image);
/** Sizes or extras to choose: the item opens first instead of going straight into the list. */
export const hasChoices = (item: MenuItem) => !!(item.sizes?.length || item.extras?.length);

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
    <img className="mv-photo" src={imageUrl(item.image, !large)} alt="" loading="lazy" />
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
