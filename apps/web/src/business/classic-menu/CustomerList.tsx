import { useState } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type {
  MenuItem,
  MenuOption,
  MenuTag,
} from '../../../../../packages/contracts/src/merchant-menu.js';
import {
  formatPrice,
  linePrice,
  menuText,
  type ListLine,
} from '../../features/merchant-menu-format.js';
import { MenuIcon } from './menu-art.js';

export const tagNames: Record<MenuTag, { ar: string; en: string }> = {
  best: { ar: 'الأكتر طلبًا', en: 'Best seller' },
  new: { ar: 'جديد', en: 'New' },
  spicy: { ar: 'حار', en: 'Spicy' },
  vegan: { ar: 'صيامي', en: 'Vegan' },
};

const Stepper = ({
  ar,
  name,
  count,
  least,
  change,
}: {
  ar: boolean;
  name: string;
  count: number;
  least: number;
  change: (count: number) => void;
}) => (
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

/** Choose a size, extras and how many, then put the item in "My list". */
export function ItemChoice({
  item,
  lang,
  add,
}: {
  item: MenuItem;
  lang: Language;
  add: (line: ListLine) => void;
}) {
  const ar = lang === 'ar';
  const [size, setSize] = useState(0);
  const [extras, setExtras] = useState<number[]>([]);
  const [count, setCount] = useState(1);
  const option = (entry: MenuOption, index: number, kind: 'size' | 'extra') => (
    <label key={index} className="mv-option">
      <input
        type={kind === 'size' ? 'radio' : 'checkbox'}
        name={'menu-size-' + item.id}
        checked={kind === 'size' ? size === index : extras.includes(index)}
        disabled={!item.available}
        onChange={() =>
          kind === 'size'
            ? setSize(index)
            : setExtras(
                extras.includes(index)
                  ? extras.filter((value) => value !== index)
                  : [...extras, index].sort((a, b) => a - b),
              )
        }
      />
      <span dir="auto">{menuText(entry.name, lang)}</span>
      <bdi>
        {kind === 'extra' && '+ '}
        {formatPrice(entry.price, lang)}
      </bdi>
    </label>
  );
  return (
    <>
      {!!item.sizes?.length && (
        <fieldset className="mv-options">
          <legend>{ar ? 'الحجم' : 'Size'}</legend>
          {item.sizes.map((entry, index) => option(entry, index, 'size'))}
        </fieldset>
      )}
      {!!item.extras?.length && (
        <fieldset className="mv-options">
          <legend>{ar ? 'إضافات' : 'Extras'}</legend>
          {item.extras.map((entry, index) => option(entry, index, 'extra'))}
        </fieldset>
      )}
      {item.available ? (
        <div className="mv-add">
          <Stepper
            ar={ar}
            name={menuText(item.name, lang)}
            count={count}
            least={1}
            change={setCount}
          />
          <button
            type="button"
            className="mv-main-button"
            onClick={() => add({ item: item.id, size, extras, count })}
          >
            <span>{ar ? 'ضيف لقايمتي' : 'Add to my list'}</span>
            <bdi>{formatPrice(linePrice(item, { size, extras }) * count, lang)}</bdi>
          </button>
        </div>
      ) : (
        <p className="mv-unavailable">{ar ? 'خلص دلوقتي' : 'Sold out for now'}</p>
      )}
    </>
  );
}

/** What the customer picked, to show at the counter. Nothing is sent to the shop. */
export function CustomerList({
  lines,
  items,
  lang,
  change,
}: {
  lines: ListLine[];
  items: Map<string, MenuItem>;
  lang: Language;
  change: (lines: ListLine[]) => void;
}) {
  const ar = lang === 'ar';
  const total = lines.reduce(
    (sum, line) => sum + linePrice(items.get(line.item)!, line) * line.count,
    0,
  );
  return (
    <div className="mv-dialog-copy">
      <h3>{ar ? 'قايمتي' : 'My list'}</h3>
      <p>
        {ar
          ? 'وري الشاشة دي للكاشير. مفيش طلب اتبعت.'
          : 'Show this screen at the counter. No order has been sent.'}
      </p>
      <ul className="mv-lines">
        {lines.map((line, index) => {
          const item = items.get(line.item)!;
          const name = menuText(item.name, lang);
          const choices = [
            item.sizes?.[line.size],
            ...line.extras.map((extra) => item.extras?.[extra]),
          ].flatMap((entry) => (entry ? [menuText(entry.name, lang)] : []));
          return (
            <li key={[line.item, line.size, line.extras.join()].join('-')}>
              <span>
                <strong dir="auto">{name}</strong>
                {choices.length > 0 && <small>{choices.join(ar ? '، ' : ', ')}</small>}
                <bdi>{formatPrice(linePrice(item, line) * line.count, lang)}</bdi>
              </span>
              <Stepper
                ar={ar}
                name={name}
                count={line.count}
                least={0}
                change={(count) =>
                  change(
                    lines.flatMap((entry, at) =>
                      at !== index ? [entry] : count ? [{ ...entry, count }] : [],
                    ),
                  )
                }
              />
            </li>
          );
        })}
      </ul>
      <p className="mv-total">
        <span>{ar ? 'المجموع' : 'Total'}</span>
        <bdi>{formatPrice(total, lang)}</bdi>
      </p>
    </div>
  );
}
