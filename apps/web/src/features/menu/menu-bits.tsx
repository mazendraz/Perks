import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type {
  ImageFit,
  MenuItem,
  MerchantMenu,
} from '../../../../../packages/contracts/src/merchant-menu.js';
import { formatPrice, hasChoices, menuText } from '../merchant-menu-format.js';
import { tagNames } from './CustomerList.js';
import { MenuIcon, type MenuIconName } from './menu-art.js';
import { readSurface } from './menu-image.js';

export { hasChoices };
/** `small` is enough for a list; the full picture is for covers and the open item. */
export type ImageUrl = (id: string, small?: boolean) => string;
type Category = MerchantMenu['categories'][number];

export const pictured = (item: MenuItem) => !!(item.cutout || item.image);

/**
 * How a product picture is shown, decided once for every template:
 * - `cut`: the product alone (background removed), on the template's own shapes;
 * - `studio`: a photo on one even background, shown whole on that same color, so the frame and
 *   the photo read as one surface;
 * - `photo`: a photograph with its scene, filling a rounded frame, cropped around its focus;
 * - `none`: no picture; the template lays the item out as text.
 */
export type ImageKind = 'cut' | 'studio' | 'photo' | 'none';
export const staticKind = (item: MenuItem): 'cut' | 'photo' | 'none' =>
  item.cutout ? 'cut' : item.image ? 'photo' : 'none';

/** A product's picture in one of the four ways above. The frame's size comes from the template. */
export function ProductImage({
  item,
  imageUrl,
  fit = 'auto',
  large,
  icon,
  label,
  className = '',
}: {
  item: MenuItem;
  imageUrl: ImageUrl;
  /** The menu's setting; a photo's own choice wins. */
  fit?: ImageFit;
  large?: boolean;
  /** Shown when there is no picture: the section's icon. */
  icon?: MenuIconName;
  /** Shown instead of the icon when there is no picture: the item's name, set large. */
  label?: string;
  className?: string;
}) {
  const [surface, setSurface] = useState<string | null>();
  const mode = item.fit && item.fit !== 'auto' ? item.fit : fit;
  const kind: ImageKind = item.cutout
    ? 'cut'
    : !item.image
      ? 'none'
      : mode === 'fit' || (mode === 'auto' && surface)
        ? 'studio'
        : 'photo';
  const style = {
    ...(surface && { '--shot-surface': surface }),
    ...(item.focus && { '--shot-focus': `${item.focus.x}% ${item.focus.y}%` }),
  } as CSSProperties;
  return (
    <span className={'mv-shot ' + className} data-kind={kind} style={style}>
      {item.cutout ? (
        <img className="mv-shot-img" src={imageUrl(item.cutout, !large)} alt="" loading="lazy" />
      ) : item.image ? (
        <img
          className="mv-shot-img"
          src={imageUrl(item.image, !large)}
          alt=""
          loading="lazy"
          onLoad={({ currentTarget }) => {
            if (mode !== 'fill') setSurface(readSurface(currentTarget));
          }}
        />
      ) : (
        <span className={'mv-shot-none' + (label ? ' named' : '')} aria-hidden="true">
          <MenuIcon name={icon ?? 'star'} size={label ? 22 : 30} />
          {label && <span dir="auto">{label}</span>}
        </span>
      )}
    </span>
  );
}

export function Price({ item, lang }: { item: MenuItem; lang: Language }) {
  return (
    <span className="mv-price">
      {!!item.sizes?.length && <small>{lang === 'ar' ? 'من ' : 'from '}</small>}
      <bdi>{formatPrice(item.price, lang)}</bdi>
    </span>
  );
}

/** How many things are in the order. */
export const CountBadge = ({ count }: { count: number }) => <b className="mv-count">{count}</b>;

export function Marks({ item, lang }: { item: MenuItem; lang: Language }) {
  const marks = item.available
    ? (item.tags ?? []).slice(0, 2).map((tag) => tagNames[tag][lang])
    : [lang === 'ar' ? 'خلص دلوقتي' : 'Sold out'];
  return marks.length ? <small className="mv-marks">{marks.join(' · ')}</small> : null;
}

/** Straight into the order, or open first when there is something to choose. */
export function AddButton({
  item,
  lang,
  quick,
  className = 'mv-plus',
}: {
  item: MenuItem;
  lang: Language;
  /** Absent on a menu that takes no orders. */
  quick?: (item: MenuItem) => void;
  className?: string;
}) {
  if (!quick || !item.available) return null;
  return (
    <button
      type="button"
      className={className}
      aria-label={(lang === 'ar' ? 'ضيف للطلب: ' : 'Add to order: ') + menuText(item.name, lang)}
      onClick={(event) => {
        event.stopPropagation();
        quick(item);
      }}
    >
      <MenuIcon name="plus" size={20} />
    </button>
  );
}

/** A section's icon, guessed from its name in either language; a star when nothing fits. */
const iconWords: [MenuIconName, RegExp][] = [
  ['cold', /iced|\bice\b|cold|frapp|smoothie|shake|ساقع|بارد|ايس|آيس|فراب|سموذي|شيك/i],
  ['leaf', /tea|matcha|herb|شاي|ماتشا|أعشاب|اعشاب|ينسون/i],
  ['fruit', /juice|fruit|fresh|lemonade|عصير|فواكه|فاكهة|فريش|ليمون/i],
  ['hot', /hot|coffee|espresso|latte|سخن|ساخن|قهوة|قهوه|اسبريسو|إسبريسو|مشروبات/i],
  ['bakery', /bake|bread|pastr|croissant|مخبوز|معجنات|كرواسون|عيش|فطاير|فطير/i],
  ['dessert', /dessert|sweet|cake|cookie|حلو|كيك|تورت|كوكيز/i],
  ['food', /food|meal|sandwich|burger|breakfast|pizza|أكل|اكل|ساندو|برجر|فطار|فطور|وجبات|بيتزا/i],
];
export const categoryIcon = (category: Pick<Category, 'name'>): MenuIconName =>
  iconWords.find(([, words]) => words.test(category.name.en + ' ' + category.name.ar))?.[0] ??
  'star';

export const countText = (count: number, lang: Language) =>
  lang === 'ar'
    ? count === 1
      ? 'صنف واحد'
      : count === 2
        ? 'صنفين'
        : count <= 10
          ? `${count} أصناف`
          : `${count} صنف`
    : `${count} item${count === 1 ? '' : 's'}`;

export const Empty = ({ lang, searching }: { lang: Language; searching: boolean }) => (
  <p className="mv-empty" role="status">
    {searching
      ? lang === 'ar'
        ? 'مفيش أصناف بالاسم ده.'
        : 'No matching items.'
      : lang === 'ar'
        ? 'لسه مفيش أصناف.'
        : 'No items yet.'}
  </p>
);

export function Chips({
  options,
  current,
  pick,
  label,
  className = '',
}: {
  options: { id: string; name: ReactNode }[];
  current: string;
  pick: (id: string) => void;
  label: string;
  className?: string;
}) {
  return (
    <div className={'mv-chips ' + className} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === current}
          onClick={() => pick(option.id)}
        >
          <bdi>{option.name}</bdi>
        </button>
      ))}
    </div>
  );
}

/** How many, from `least` to 99. */
export function Count({
  lang,
  name,
  count,
  least = 1,
  change,
}: {
  lang: Language;
  name: string;
  count: number;
  least?: number;
  change: (count: number) => void;
}) {
  const ar = lang === 'ar';
  return (
    <span className="mv-stepper" role="group" aria-label={(ar ? 'عدد ' : 'Quantity of ') + name}>
      <button
        type="button"
        aria-label={ar ? 'قلّل واحد' : 'One less'}
        disabled={count <= least}
        onClick={() => change(count - 1)}
      >
        <MenuIcon name="minus" size={18} />
      </button>
      <b aria-live="polite">{count}</b>
      <button
        type="button"
        aria-label={ar ? 'زوّد واحد' : 'One more'}
        disabled={count >= 99}
        onClick={() => change(count + 1)}
      >
        <MenuIcon name="plus" size={18} />
      </button>
    </span>
  );
}
