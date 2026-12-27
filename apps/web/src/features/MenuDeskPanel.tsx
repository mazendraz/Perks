import { useEffect, useState } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import type { MenuDesk } from '../../../../packages/contracts/src/menu-order.js';
import { api, errorText } from '../api.js';
import { intlLocale } from '../locale.js';
import { menuText } from './merchant-menu-format.js';

const PAUSES = [15, 30, 60, 0] as const;

/**
 * The shift's switches: stop new menu orders for a while, mark what ran out, and (for the owner)
 * the hours each branch takes orders. Customers see every change within seconds.
 */
export function MenuDeskPanel({
  merchantId,
  lang,
  branch,
  hours = false,
  compact = false,
}: {
  merchantId: string;
  lang: Language;
  branch?: string;
  hours?: boolean;
  /** At the counter: two small buttons beside the orders' title, so the orders come first. */
  compact?: boolean;
}) {
  const ar = lang === 'ar';
  const [desk, setDesk] = useState<MenuDesk | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(''),
    [query, setQuery] = useState(''),
    [open, setOpen] = useState<'pause' | 'stock' | null>(null);
  const base = '/merchants/' + merchantId + '/menu-desk';
  useEffect(() => {
    let active = true;
    const load = () =>
      void api<MenuDesk>(base)
        .then((next) => active && setDesk(next))
        .catch((e) => active && setError(errorText(e, lang)));
    load();
    const timer = window.setInterval(() => {
      if (!document.hidden) load();
    }, 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [base]);
  const change = async (key: string, path: string, method: 'POST' | 'PUT', body: object) => {
    setBusy(key);
    setError('');
    try {
      setDesk(await api<MenuDesk>(base + path, { method, body }));
    } catch (e) {
      setError(errorText(e, lang));
      // Whatever was shown ahead of the answer goes back to what is saved.
      await api<MenuDesk>(base)
        .then(setDesk)
        .catch(() => {});
    } finally {
      setBusy('');
    }
  };
  if (!desk)
    return error ? (
      <p className="error-text" role="alert">
        {error}
      </p>
    ) : null;
  const branches = desk.branches.filter((b) => !branch || b.id === branch);
  const soldOut = desk.items.filter((item) => item.soldOut);
  const needle = query.trim().toLowerCase();
  const shown = desk.items.filter(
    (item) =>
      item.available &&
      (!needle || (item.name.ar + ' ' + item.name.en).toLowerCase().includes(needle)),
  );
  const time = (at: string) =>
    new Date(at).toLocaleTimeString(intlLocale(lang), { hour: 'numeric', minute: '2-digit' });
  type Desk = MenuDesk['branches'][number];
  const stateText = (b: Desk) =>
    b.state === 'paused'
      ? ar
        ? 'الطلبات من المنيو واقفة'
        : 'Menu orders are paused'
      : b.state === 'closed'
        ? ar
          ? 'برّه مواعيد الطلبات'
          : 'Outside order hours'
        : ar
          ? 'المنيو بيستقبل طلبات'
          : 'Taking menu orders';
  const pausedText = (b: Desk) =>
    b.pausedUntil
      ? (ar ? 'بترجع لوحدها ' : 'Back at ') + time(b.pausedUntil)
      : ar
        ? 'لحد ما ترجّعها'
        : 'Until you resume';
  const resume = (b: Desk) => (
    <button
      type="button"
      className="primary small"
      disabled={!!busy}
      aria-busy={busy === 'pause' + b.id}
      onClick={() =>
        void change('pause' + b.id, `/branches/${b.id}/pause`, 'POST', { minutes: null })
      }
    >
      {ar ? 'رجّع الطلبات' : 'Resume orders'}
    </button>
  );
  const pauseChoices = (b: Desk) => (
    <div className="menu-desk-choices">
      {PAUSES.map((minutes) => (
        <button
          key={minutes}
          type="button"
          className="secondary small"
          disabled={!!busy}
          onClick={() => {
            setOpen(null);
            void change('pause' + b.id, `/branches/${b.id}/pause`, 'POST', { minutes });
          }}
        >
          {minutes === 0
            ? ar
              ? 'لحد ما أرجّعها'
              : 'Until I resume'
            : minutes === 60
              ? ar
                ? 'ساعة'
                : '1 hour'
              : ar
                ? `${minutes} دقيقة`
                : `${minutes} min`}
        </button>
      ))}
    </div>
  );
  const stockList = (
    <>
      <p className="muted">
        {ar
          ? 'علّم على اللي خلص، وهيقف طلبه من المنيو على طول. شيل العلامة لما يرجع.'
          : 'Tick what ran out and customers cannot order it. Untick it when it is back.'}
      </p>
      {desk.items.length > 8 && (
        <input
          type="search"
          aria-label={ar ? 'دوّر على صنف' : 'Find an item'}
          placeholder={ar ? 'دوّر على صنف' : 'Find an item'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      <ul className="menu-desk-items">
        {shown.map((item) => (
          <li key={item.id}>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={item.soldOut}
                disabled={busy === item.id}
                onChange={(e) => {
                  const next = e.target.checked;
                  // Shown at once; the server's answer then replaces it.
                  setDesk({
                    ...desk,
                    items: desk.items.map((i) => (i.id === item.id ? { ...i, soldOut: next } : i)),
                  });
                  void change(item.id, '/items/' + item.id, 'POST', { soldOut: next });
                }}
              />
              <span>
                {menuText(item.name, lang)} <small>{menuText(item.category, lang)}</small>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </>
  );
  const problem = error && (
    <p className="error-text" role="alert">
      {error}
    </p>
  );
  if (compact) {
    const here = branches[0];
    const toggle = (what: 'pause' | 'stock') => setOpen(open === what ? null : what);
    return (
      <>
        <div className="menu-desk-buttons">
          {here && here.state !== 'paused' && (
            <button
              type="button"
              className="secondary small"
              aria-expanded={open === 'pause'}
              onClick={() => toggle('pause')}
            >
              {ar ? 'وقّف الطلبات' : 'Pause orders'}
            </button>
          )}
          {desk.items.length > 0 && (
            <button
              type="button"
              className="secondary small"
              aria-expanded={open === 'stock'}
              onClick={() => toggle('stock')}
            >
              {ar ? 'أصناف خلصت' : 'Sold out'}
              {soldOut.length > 0 && <span className="badge">{soldOut.length}</span>}
            </button>
          )}
        </div>
        {problem}
        {here && here.state !== 'open' && (
          <div className={'menu-desk-branch ' + here.state} role="status">
            <strong>{stateText(here)}</strong>
            {here.state === 'paused' && (
              <>
                <small>{pausedText(here)}</small>
                {resume(here)}
              </>
            )}
          </div>
        )}
        {open === 'pause' && here && here.state !== 'paused' && (
          <div className="menu-desk-open">{pauseChoices(here)}</div>
        )}
        {open === 'stock' && <div className="menu-desk-open">{stockList}</div>}
      </>
    );
  }
  return (
    <div className="menu-desk">
      {problem}
      {branches.map((b) => (
        <div className={'menu-desk-branch ' + b.state} key={b.id}>
          <div className="menu-desk-state" role="status">
            <strong>{stateText(b)}</strong>
            <small>
              {branches.length > 1 || !branch ? b.name : ''}
              {b.state === 'paused'
                ? (branches.length > 1 || !branch ? ' · ' : '') + pausedText(b)
                : ''}
            </small>
          </div>
          {b.state === 'paused' ? (
            resume(b)
          ) : (
            <details className="menu-desk-pause">
              <summary>{ar ? 'وقّف الطلبات شوية' : 'Pause orders'}</summary>
              {pauseChoices(b)}
            </details>
          )}
          {hours && (
            <OrderHours
              key={(b.openAt ?? '') + (b.closeAt ?? '')}
              openAt={b.openAt}
              closeAt={b.closeAt}
              ar={ar}
              busy={busy === 'hours' + b.id}
              save={(openAt, closeAt) =>
                void change('hours' + b.id, `/branches/${b.id}/hours`, 'PUT', { openAt, closeAt })
              }
            />
          )}
        </div>
      ))}
      {desk.items.length > 0 && (
        <details className="menu-desk-stock">
          <summary>
            {ar ? 'أصناف خلصت' : 'Sold out items'}
            {soldOut.length > 0 && <span className="badge">{soldOut.length}</span>}
          </summary>
          {stockList}
        </details>
      )}
    </div>
  );
}

function OrderHours({
  openAt,
  closeAt,
  ar,
  busy,
  save,
}: {
  openAt: string | null;
  closeAt: string | null;
  ar: boolean;
  busy: boolean;
  save: (openAt: string | null, closeAt: string | null) => void;
}) {
  const [from, setFrom] = useState(openAt ?? '10:00'),
    [to, setTo] = useState(closeAt ?? '23:00');
  return (
    <details className="menu-desk-pause">
      <summary>
        {ar ? 'مواعيد الطلب من المنيو: ' : 'Menu order hours: '}
        {openAt && closeAt ? (
          <bdi dir="ltr">
            {openAt} – {closeAt}
          </bdi>
        ) : ar ? (
          'طول اليوم'
        ) : (
          'all day'
        )}
      </summary>
      <form
        className="menu-desk-hours"
        onSubmit={(event) => {
          event.preventDefault();
          save(from, to);
        }}
      >
        <label>
          {ar ? 'من' : 'From'}
          <input type="time" required value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          {ar ? 'لحد' : 'To'}
          <input type="time" required value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <button className="primary small" disabled={busy || from === to} aria-busy={busy}>
          {ar ? 'احفظ' : 'Save'}
        </button>
        {openAt && (
          <button
            type="button"
            className="secondary small"
            disabled={busy}
            onClick={() => save(null, null)}
          >
            {ar ? 'طول اليوم' : 'All day'}
          </button>
        )}
      </form>
      <small className="muted">
        {ar
          ? 'لو بتقفل بعد نص الليل اكتب وقت القفل عادي، زي 02:00.'
          : 'If you close after midnight, just enter the closing time, like 02:00.'}
      </small>
    </details>
  );
}
