import { useEffect, useRef, useState } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import { ApiError, errorText } from '../../api.js';
import {
  finalStatus,
  stampRefusal,
  stampWaiting,
  type MenuOrdering,
  type SentOrder,
} from './menu-order.js';

/** How long a stamp that could not be asked for waits before it is asked for again. */
const STAMP_RETRY_MS = 15_000;
/** The answer never came or the server was busy: not a refusal, so the stamp is still owed. */
export const stampRetryable = (error: unknown) =>
  !(error instanceof ApiError) || error.status === 0 || error.status === 429 || error.status >= 500;

export type UpdateSent = (change: (list: SentOrder[]) => SentOrder[]) => void;
const patch = (update: UpdateSent, id: string, change: Partial<SentOrder>) =>
  update((list) => list.map((order) => (order.id === id ? { ...order, ...change } : order)));

/** Follows the open orders every few seconds while the page is in view. */
export function useOrderFollow(
  orders: MenuOrdering | undefined,
  sent: SentOrder[],
  update: UpdateSent,
) {
  const [checkedAt, setCheckedAt] = useState<number>();
  const [checkFailed, setCheckFailed] = useState(false);
  const [checkRun, checkAgain] = useState(0);
  const latest = useRef(sent);
  latest.current = sent;
  const openIds = sent
    .filter((order) => !finalStatus(order.status))
    .map((order) => order.id)
    .join();
  useEffect(() => {
    if (!openIds || !orders) return;
    let active = true;
    const check = async () => {
      if (document.hidden) return;
      const open = latest.current.filter((order) => !finalStatus(order.status));
      const answers = await Promise.allSettled(open.map((order) => orders.status(order)));
      if (!active) return;
      setCheckFailed(answers.some((answer) => answer.status === 'rejected'));
      if (answers.some((answer) => answer.status === 'fulfilled')) setCheckedAt(Date.now());
      answers.forEach((answer, at) => {
        if (answer.status !== 'fulfilled') return;
        const now = answer.value,
          was = open[at]!;
        if (now.status === 'ready' && was.status !== 'ready') navigator.vibrate?.([120, 80, 120]);
        if (
          now.status !== was.status ||
          now.paid !== was.paid ||
          now.stamped !== was.stamped ||
          now.readyAt !== (was.readyAt ?? null)
        )
          patch(update, now.id, {
            status: now.status,
            paid: now.paid,
            stamped: now.stamped,
            rejectReason: now.rejectReason,
            readyAt: now.readyAt,
            branchName: now.branchName ?? was.branchName,
          });
      });
    };
    void check();
    const timer = window.setInterval(() => void check(), 5000);
    const back = () => void check();
    window.addEventListener('online', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('online', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [orders, openIds, checkRun]);
  return {
    following: !!openIds,
    checkedAt,
    checkFailed,
    checkAgain: () => checkAgain((n) => n + 1),
  };
}

/**
 * Puts a paid order's stamp on the customer's card: by a tap, or on its own when the card was opened
 * for this order. The server gives an order one stamp at most, whoever asks and however often.
 */
export function useOrderStamp({
  orders,
  sent,
  update,
  membershipId,
  lang,
  onStamped,
}: {
  orders: MenuOrdering | undefined;
  sent: SentOrder[];
  update: UpdateSent;
  membershipId?: string;
  lang: Language;
  onStamped?: () => void;
}) {
  const ar = lang === 'ar';
  const [stamping, setStamping] = useState<string>();
  const [resting, setResting] = useState(false);
  // One question at a time, also before the busy state is drawn.
  const asking = useRef(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const note = (id: string, text: string) => setNotes((all) => ({ ...all, [id]: text }));
  const addStamp = async (order: SentOrder) => {
    if (!orders || !membershipId || asking.current) return;
    asking.current = true;
    setStamping(order.id);
    note(order.id, '');
    try {
      const result = await orders.stamp(order, membershipId);
      if (result.outcome === 'awarded') {
        patch(update, order.id, { stamped: true, claim: undefined });
        onStamped?.();
        note(
          order.id,
          result.rewardEarned
            ? ar
              ? 'الختم اتضاف، وكسبت مكافأة! افتح كارتك.'
              : 'Stamp added, and you earned a reward! Open your card.'
            : ar
              ? 'الختم اتضاف على كارتك.'
              : 'The stamp was added to your card.',
        );
      } else if (result.reason === 'not_paid')
        // The cashier took the payment back meanwhile: the order waits for it again.
        patch(update, order.id, { paid: false });
      else {
        // Refused once is not asked again on its own; the button stays for another try.
        patch(
          update,
          order.id,
          result.reason === 'already_stamped'
            ? { stamped: true, claim: undefined }
            : { claim: undefined },
        );
        note(order.id, stampRefusal(result.reason, ar));
      }
    } catch (error) {
      if (stampRetryable(error)) setResting(true);
      else patch(update, order.id, { claim: undefined });
      note(order.id, errorText(error, lang));
    } finally {
      asking.current = false;
      setStamping(undefined);
    }
  };
  const due = sent.find(
    (order) => order.paid && stampWaiting(order) && !!membershipId && order.claim === membershipId,
  );
  useEffect(() => {
    if (due && !stamping && !resting) void addStamp(due);
  }, [due?.id, stamping, resting, membershipId]);
  useEffect(() => {
    if (!resting) return;
    const timer = window.setTimeout(() => setResting(false), STAMP_RETRY_MS);
    return () => window.clearTimeout(timer);
  }, [resting]);
  return { stamping, notes, note, addStamp };
}
