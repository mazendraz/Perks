import { useState } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type { MenuItem, MenuTag } from '../../../../../packages/contracts/src/merchant-menu.js';
import {
  formatPrice,
  lineChoices,
  linePrice,
  menuText,
  type ListLine,
} from '../merchant-menu-format.js';
import { MenuIcon } from './menu-art.js';
import type { MenuOrdering, SentOrder } from './menu-order.js';
import { errorText } from '../../api.js';

export const tagNames: Record<MenuTag, { ar: string; en: string }> = {
  best: { ar: 'الأكتر طلبًا', en: 'Best seller' },
  new: { ar: 'جديد', en: 'New' },
  spicy: { ar: 'حار', en: 'Spicy' },
  vegan: { ar: 'صيامي', en: 'Vegan' },
};

function Stepper({
  ar,
  name,
  count,
  change,
}: {
  ar: boolean;
  name: string;
  count: number;
  change: (count: number) => void;
}) {
  return (
    <span className="mv-stepper" role="group" aria-label={(ar ? 'عدد ' : 'Quantity of ') + name}>
      <button
        type="button"
        aria-label={count === 1 ? (ar ? 'شيله' : 'Remove') : ar ? 'قلّل واحد' : 'One less'}
        onClick={() => change(count - 1)}
      >
        <MenuIcon name={count === 1 ? 'close' : 'minus'} size={18} />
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

const total = (lines: ListLine[], items: Map<string, MenuItem>) =>
  lines.reduce((sum, line) => sum + linePrice(items.get(line.item)!, line) * line.count, 0);

/**
 * The customer's order: change it, then either send it to the shop (a menu with ordering, `send`)
 * or confirm it into a summary to show the cashier, who takes the order and the payment.
 */
export function CustomerList({
  lines,
  items,
  lang,
  change,
  done,
  onConfirm,
  send,
  onSent,
}: {
  lines: ListLine[];
  items: Map<string, MenuItem>;
  lang: Language;
  change: (lines: ListLine[]) => void;
  /** The order was confirmed into the summary for the cashier. */
  onConfirm?: () => void;
  /** Close the order; `clear` after the customer finished at the counter. */
  done: (clear: boolean) => void;
  /** The shop takes orders from the menu: confirming sends the order instead of showing it. */
  send?: MenuOrdering['send'];
  onSent?: (order: SentOrder) => void;
}) {
  const ar = lang === 'ar';
  const [confirmed, setConfirmed] = useState<Date>();
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const sendOrder = async () => {
    if (!send || busy) return;
    setBusy(true);
    setProblem('');
    try {
      const order = await send(lines, { label, note });
      onConfirm?.();
      onSent?.(order);
    } catch (error) {
      setProblem(errorText(error, lang));
    } finally {
      setBusy(false);
    }
  };
  const sum = total(lines, items);
  const count = lines.reduce((all, line) => all + line.count, 0);
  if (confirmed)
    return (
      <div className="mv-dialog-copy mv-receipt">
        <span className="mv-receipt-mark" aria-hidden="true">
          <MenuIcon name="check" size={30} />
        </span>
        <h3>{ar ? 'طلبك جاهز تعرضه' : 'Your order is ready to show'}</h3>
        <p>
          {ar
            ? 'وري الشاشة دي للكاشير وهو هيسجّل الطلب ويحاسبك.'
            : 'Show this screen to the cashier, who will take the order and payment.'}
        </p>
        <time dateTime={confirmed.toISOString()}>
          {confirmed.toLocaleTimeString(ar ? 'ar-EG' : 'en-GB', {
            hour: 'numeric',
            minute: '2-digit',
          })}
        </time>
        <ul className="mv-lines">
          {lines.map((line, index) => {
            const item = items.get(line.item)!;
            const choices = lineChoices(item, line, lang);
            return (
              <li key={index}>
                <span>
                  <strong dir="auto">
                    <bdi>{line.count}×</bdi> {menuText(item.name, lang)}
                  </strong>
                  {choices.length > 0 && <small dir="auto">{choices.join(ar ? '، ' : ', ')}</small>}
                  {line.note && (
                    <small className="mv-line-note" dir="auto">
                      {line.note}
                    </small>
                  )}
                </span>
                <bdi>{formatPrice(linePrice(item, line) * line.count, lang)}</bdi>
              </li>
            );
          })}
        </ul>
        <p className="mv-total">
          <span>{ar ? 'المجموع' : 'Total'}</span>
          <bdi>{formatPrice(sum, lang)}</bdi>
        </p>
        <div className="mv-receipt-actions">
          <button type="button" className="mv-ghost" onClick={() => setConfirmed(undefined)}>
            {ar ? 'عدّل الطلب' : 'Change the order'}
          </button>
          <button type="button" className="mv-main-button" onClick={() => done(true)}>
            <span>{ar ? 'خلصت، امسح الطلب' : 'Done, clear the order'}</span>
          </button>
        </div>
      </div>
    );
  return (
    <div className="mv-dialog-copy">
      <h3>{ar ? 'طلبك' : 'Your order'}</h3>
      <ul className="mv-lines">
        {lines.map((line, index) => {
          const item = items.get(line.item)!;
          const name = menuText(item.name, lang);
          const choices = lineChoices(item, line, lang);
          return (
            <li key={index}>
              <span>
                <strong dir="auto">{name}</strong>
                {choices.length > 0 && <small dir="auto">{choices.join(ar ? '، ' : ', ')}</small>}
                {line.note && (
                  <small className="mv-line-note" dir="auto">
                    {line.note}
                  </small>
                )}
                <bdi>{formatPrice(linePrice(item, line) * line.count, lang)}</bdi>
              </span>
              <Stepper
                ar={ar}
                name={name}
                count={line.count}
                change={(next) =>
                  change(
                    lines.flatMap((entry, at) =>
                      at !== index ? [entry] : next ? [{ ...entry, count: next }] : [],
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
        <bdi>{formatPrice(sum, lang)}</bdi>
      </p>
      {send && (
        <div className="mv-order-details">
          <label>
            <span>
              {ar ? 'رقم الترابيزة أو اسمك (اختياري)' : 'Table number or your name (optional)'}
            </span>
            <input
              value={label}
              maxLength={40}
              dir="auto"
              autoComplete="off"
              onChange={(event) => setLabel(event.target.value)}
            />
          </label>
          <label>
            <span>{ar ? 'ملاحظة للمحل (اختياري)' : 'A note for the shop (optional)'}</span>
            <textarea
              value={note}
              maxLength={200}
              rows={2}
              dir="auto"
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
        </div>
      )}
      {problem && (
        <p className="mv-order-problem" role="alert">
          {problem}
        </p>
      )}
      <div className="mv-add">
        <button
          type="button"
          className="mv-main-button"
          disabled={busy}
          aria-busy={busy}
          onClick={() => {
            if (send) {
              void sendOrder();
              return;
            }
            setConfirmed(new Date());
            onConfirm?.();
          }}
        >
          <span>
            {send
              ? busy
                ? ar
                  ? 'بيتبعت…'
                  : 'Sending…'
                : ar
                  ? 'ابعت الطلب للمحل'
                  : 'Send order to the shop'
              : ar
                ? 'أكّد الطلب'
                : 'Confirm order'}
          </span>
          <span className="mv-list-sum">
            <b>{count}</b>
            <bdi>{formatPrice(sum, lang)}</bdi>
          </span>
        </button>
      </div>
    </div>
  );
}
