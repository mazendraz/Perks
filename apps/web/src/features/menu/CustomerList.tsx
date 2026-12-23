import { useEffect, useState } from 'react';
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
import type { BranchOrdersState } from '../../../../../packages/contracts/src/menu-order.js';
import {
  clearDetails,
  keepDetails,
  readDetails,
  type MenuOrdering,
  type SentOrder,
} from './menu-order.js';
import { ApiError, errorText } from '../../api.js';

/** A branch the order can go to, as the live menu lists it. */
export type OrderBranch = {
  id: string;
  name: string;
  located: boolean;
  /** Paused by the team, or outside its order hours. */
  orders?: BranchOrdersState;
};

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
  nearest,
  onSent,
  branches = [],
  branch,
  chooseBranch,
  onStale,
  dropped = [],
  detailsKey,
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
  /** Finds the closest branch when the customer did not choose one. */
  nearest?: MenuOrdering['nearest'];
  onSent?: (order: SentOrder) => void;
  /** The shop's open branches; with several and no branch from the QR, the customer picks one. */
  branches?: OrderBranch[];
  branch?: string;
  chooseBranch?: (id: string) => void;
  /** The menu changed under the order (a price or an item): load it again before a new yes. */
  onStale?: () => void;
  /** Items just taken off the order because they ran out. */
  dropped?: string[];
  /** Where this phone keeps the table and note until the order is sent. */
  detailsKey?: string;
}) {
  const ar = lang === 'ar';
  const [confirmed, setConfirmed] = useState<Date>();
  const [label, setLabel] = useState(() => readDetails(detailsKey).label);
  const [note, setNote] = useState(() => readDetails(detailsKey).note);
  useEffect(() => keepDetails(detailsKey, { label, note }), [detailsKey, label, note]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const sendOrder = async () => {
    if (!send || busy) return;
    setBusy(true);
    setProblem('');
    try {
      let to = target?.id;
      if (!to && mapped) {
        to = (await nearest?.(branches.map((entry) => entry.id))) ?? undefined;
        // Kept as the choice, so sending again after a failure is the same order.
        if (to) chooseBranch?.(to);
      }
      if (!to) throw new ApiError('MENU_ORDER_BRANCH_REQUIRED', 422);
      const order = await send(lines, {
        label,
        note,
        total: sum,
        branch: to,
      });
      onConfirm?.();
      clearDetails(detailsKey);
      onSent?.(order);
    } catch (error) {
      setProblem(errorText(error, lang));
      if (
        error instanceof ApiError &&
        [
          'MENU_ORDER_PRICE_CHANGED',
          'MENU_ORDER_CHANGED',
          'MENU_ORDERS_PAUSED',
          'MENU_ORDERS_OUTSIDE_HOURS',
        ].includes(error.code)
      )
        onStale?.();
    } finally {
      setBusy(false);
    }
  };
  const sum = total(lines, items);
  const count = lines.reduce((all, line) => all + line.count, 0);
  // The branch from the QR, or the only one; otherwise the customer's own pick.
  const target =
    branches.find((entry) => entry.id === branch) ??
    (branches.length === 1 ? branches[0] : undefined);
  const mapped = !!nearest && branches.some((entry) => entry.located);
  const shut = send && target?.orders && target.orders !== 'open' ? target.orders : undefined;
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
      {dropped.length > 0 && (
        <p className="mv-order-problem" role="alert">
          {ar
            ? `${dropped.join('، ')} خلص، فاتشال من طلبك. راجع المجموع قبل ما تبعت.`
            : `${dropped.join(', ')} ran out and was taken off your order. Check the total before sending.`}
        </p>
      )}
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
          {branches.length > 1 && (
            <label>
              <span>{ar ? 'إنت في أنهي فرع؟' : 'Which branch are you at?'}</span>
              <select
                value={target?.id ?? ''}
                required={!mapped}
                onChange={(event) => chooseBranch?.(event.target.value)}
              >
                <option value="" disabled={!mapped}>
                  {mapped
                    ? ar
                      ? 'أقرب فرع ليا'
                      : 'The closest to me'
                    : ar
                      ? 'اختار الفرع'
                      : 'Choose the branch'}
                </option>
                {branches.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            </label>
          )}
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
      {shut && (
        <p className="mv-order-problem" role="status">
          {shut === 'paused'
            ? ar
              ? 'المحل موقّف الطلبات من المنيو شوية بسبب الزحمة. جرّب كمان شوية أو اطلب من الكاشير.'
              : 'The shop paused menu orders for a little while. Try again soon or order at the counter.'
            : ar
              ? 'الطلب من المنيو مقفول دلوقتي عشان برّه مواعيد المحل.'
              : 'Menu orders are closed now, outside the shop’s hours.'}
        </p>
      )}
      {problem && !dropped.length && (
        <p className="mv-order-problem" role="alert">
          {problem}
        </p>
      )}
      <div className="mv-add">
        <button
          type="button"
          className="mv-main-button"
          disabled={busy || !!shut}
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
