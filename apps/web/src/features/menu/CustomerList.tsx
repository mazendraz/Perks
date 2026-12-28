import { useEffect, useId, useRef, useState } from 'react';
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
import { CountBadge } from './menu-bits.js';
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
  spicy: { ar: 'سبايسي', en: 'Spicy' },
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
 * The customer's order: change it, say where they sit, then send it to the shop. The owner's
 * preview is the same screen without `send`: the button says that nothing is sent.
 */
export function CustomerList({
  lines,
  items,
  lang,
  change,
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
  table,
  priceNote,
}: {
  lines: ListLine[];
  items: Map<string, MenuItem>;
  lang: Language;
  change: (lines: ListLine[]) => void;
  /** The order reached the shop. */
  onConfirm?: () => void;
  /** Absent in the owner's preview. */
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
  /** The table printed on the QR: nothing to type, unless the customer moved. */
  table?: string;
  /** What the prices include, as the shop states it. */
  priceNote?: string;
}) {
  const ar = lang === 'ar';
  const labelProblem = useId();
  const [tried, setTried] = useState(false);
  const [seated, setSeated] = useState(!!table);
  const [typed, setLabel] = useState(() => readDetails(detailsKey).label);
  const label = seated && table ? (ar ? 'ترابيزة ' : 'Table ') + table : typed;
  const [note, setNote] = useState(() => readDetails(detailsKey).note);
  useEffect(() => keepDetails(detailsKey, { label: typed, note }), [detailsKey, typed, note]);
  const [nameless, setNameless] = useState(false);
  const labelInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const sendOrder = async () => {
    if (busy) return;
    // The counter calls the order by the table or the name.
    if (!label.trim()) {
      setNameless(true);
      labelInput.current?.focus();
      return;
    }
    if (!send) return setTried(true);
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
  const shut = target?.orders && target.orders !== 'open' ? target.orders : undefined;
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
      {priceNote && <p className="mv-price-note">{priceNote}</p>}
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
        {seated && (
          <p className="mv-table">
            <span>
              {ar ? 'الطلب هيجيلك على ' : 'Your order comes to '}
              <strong>{label}</strong>
            </span>
            <button type="button" onClick={() => setSeated(false)}>
              {ar ? 'غيّر' : 'Change'}
            </button>
          </p>
        )}
        <label hidden={seated}>
          <span>{ar ? 'رقم الترابيزة أو اسمك' : 'Table number or your name'}</span>
          <input
            ref={labelInput}
            required
            aria-invalid={nameless || undefined}
            aria-describedby={nameless ? labelProblem : undefined}
            value={label}
            maxLength={40}
            dir="auto"
            autoComplete="off"
            onChange={(event) => {
              setLabel(event.target.value);
              setNameless(false);
            }}
          />
          {nameless && (
            <small id={labelProblem} className="mv-order-problem" role="alert">
              {ar
                ? 'اكتب رقم الترابيزة أو اسمك عشان الكاشير يعرف الطلب لمين.'
                : 'Write your table number or name so the cashier knows whose order it is.'}
            </small>
          )}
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
      {tried && (
        <p className="mv-order-problem" role="status">
          {ar
            ? 'دي معاينة، فالطلب ماتبعتش. عند الزبون بيوصل للكاشير على طول.'
            : 'This is a preview, so nothing was sent. For customers it goes straight to the cashier.'}
        </p>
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
          onClick={() => void sendOrder()}
        >
          <span>
            {busy
              ? ar
                ? 'بيتبعت…'
                : 'Sending…'
              : ar
                ? 'ابعت الطلب للمحل'
                : 'Send order to the shop'}
          </span>
          <span className="mv-list-sum">
            <CountBadge count={count} />
            <bdi>{formatPrice(sum, lang)}</bdi>
          </span>
        </button>
      </div>
    </div>
  );
}
