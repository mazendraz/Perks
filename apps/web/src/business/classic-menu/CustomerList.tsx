import { useEffect, useState } from 'react';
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
  spicy: { ar: 'سبايسي', en: 'Spicy' },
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
            <span>{ar ? 'ضيف للطلب' : 'Add to order'}</span>
            <bdi>{formatPrice(linePrice(item, { size, extras }) * count, lang)}</bdi>
          </button>
        </div>
      ) : (
        <p className="mv-unavailable">{ar ? 'خلص دلوقتي' : 'Sold out for now'}</p>
      )}
    </>
  );
}

type DemoStatus = 'new' | 'accepted' | 'ready';
const demoStatus: Record<DemoStatus, { ar: string; en: string }> = {
  new: {
    ar: 'طلبك وصل للمحل، مستني يتقبل',
    en: 'Your order reached the shop, waiting to be accepted',
  },
  accepted: {
    ar: 'المحل قبل طلبك وبيجهّزه',
    en: 'The shop accepted your order and is preparing it',
  },
  ready: { ar: 'طلبك جاهز، استلمه', en: 'Your order is ready, pick it up' },
};

/**
 * The landing page's order: change it, then "send" it. On a shop's real menu the order reaches the
 * cashier; here (a demo) nothing is sent, and the cashier's answers are played out on a timer.
 */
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
  const [sent, setSent] = useState<DemoStatus>();
  useEffect(() => {
    if (!sent || sent === 'ready') return;
    const timer = window.setTimeout(() => setSent(sent === 'new' ? 'accepted' : 'ready'), 2200);
    return () => window.clearTimeout(timer);
  }, [sent]);
  const total = lines.reduce(
    (sum, line) => sum + linePrice(items.get(line.item)!, line) * line.count,
    0,
  );
  if (sent)
    return (
      <div className="mv-dialog-copy mv-demo-sent" role="status" aria-live="polite">
        <span className="mv-demo-number">
          <small>{ar ? 'طلب رقم' : 'Order'}</small>
          <b>#7</b>
        </span>
        <h3>{demoStatus[sent][lang]}</h3>
        <ol className="mv-demo-steps">
          {(['new', 'accepted', 'ready'] as DemoStatus[]).map((step) => (
            <li
              key={step}
              className={
                step === sent
                  ? 'now'
                  : ['new', 'accepted', 'ready'].indexOf(step) <
                      ['new', 'accepted', 'ready'].indexOf(sent)
                    ? 'done'
                    : ''
              }
            >
              {step === 'new'
                ? ar
                  ? 'وصل للمحل'
                  : 'Received'
                : step === 'accepted'
                  ? ar
                    ? 'بيتجهّز'
                    : 'Preparing'
                  : ar
                    ? 'جاهز'
                    : 'Ready'}
            </li>
          ))}
        </ol>
        <p className="mv-demo-note">
          {ar
            ? 'ده ديمو. في محلك الطلب بيرن عند الكاشير، وهو اللي بيقبله ويقول إنه جاهز.'
            : 'A demo. In your shop the order rings at the cashier, who accepts it and marks it ready.'}
        </p>
        {sent === 'ready' && (
          <button
            type="button"
            className="mv-main-button"
            onClick={() => {
              setSent(undefined);
              change([]);
            }}
          >
            <span>{ar ? 'اطلب تاني' : 'Order again'}</span>
          </button>
        )}
      </div>
    );
  return (
    <div className="mv-dialog-copy">
      <h3>{ar ? 'طلبك' : 'Your order'}</h3>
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
      <div className="mv-add">
        <button type="button" className="mv-main-button" onClick={() => setSent('new')}>
          <span>{ar ? 'ابعت الطلب للمحل' : 'Send order to the shop'}</span>
          <bdi>{formatPrice(total, lang)}</bdi>
        </button>
      </div>
    </div>
  );
}
