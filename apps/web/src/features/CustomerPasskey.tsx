import { useEffect, useState } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import { errorText } from '../api.js';
import {
  lockName,
  openWithPasskey,
  passkeyCancelled,
  passkeysSupported,
  passkeyState,
  removePasskeys,
  savePasskey,
} from '../passkey.js';

export function usePasskeysSupported() {
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    let alive = true;
    void passkeysSupported().then((value) => {
      if (alive) setSupported(value);
    });
    return () => {
      alive = false;
    };
  }, []);
  return supported;
}

/** "I already have Perks cards": one look at the phone and this browser knows its customer. */
export function PasskeyOpen({
  lang,
  primary = false,
  onOpened,
}: {
  lang: Language;
  primary?: boolean;
  onOpened: () => Promise<void>;
}) {
  const ar = lang === 'ar',
    supported = usePasskeysSupported(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  if (!supported) return null;
  const open = async () => {
    setBusy(true);
    setError('');
    try {
      await openWithPasskey();
      await onOpened();
    } catch (e) {
      setError(
        passkeyCancelled(e)
          ? ar
            ? 'ما اتفتحش. لو ما فعّلتش الفتح ده قبل كده، استخدم طريقة تانية.'
            : 'Not opened. If you never turned this on, use another way.'
          : errorText(e, lang),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="passkey-open">
      <button
        type="button"
        className={(primary ? 'primary' : 'secondary') + ' full'}
        disabled={busy}
        aria-busy={busy}
        onClick={() => void open()}
      >
        {busy
          ? ar
            ? 'بنفتح كروتك…'
            : 'Opening your cards…'
          : ar
            ? 'عندي كروت Perks، افتحها'
            : 'I have Perks cards, open them'}
      </button>
      <small>{ar ? `بـ${lockName(true)}، من غير تسجيل.` : `With ${lockName(false)}.`}</small>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const LATER = 'nuqta-passkey-later',
  LATER_MS = 14 * 24 * 60 * 60 * 1000;
function putOff() {
  try {
    return Date.now() - Number(localStorage.getItem(LATER) || 0) < LATER_MS;
  } catch {
    return false;
  }
}

/** Turns it on, once for the account. On the card it is an offer; in My account it stays. */
export function PasskeySetup({ lang, offer = false }: { lang: Language; offer?: boolean }) {
  const ar = lang === 'ar',
    supported = usePasskeysSupported(),
    [state, setState] = useState<'unknown' | 'off' | 'on' | 'done' | 'hidden'>('unknown'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    if (!supported) return;
    let alive = true;
    void passkeyState()
      .then((value) => {
        if (alive) setState(!value.canAdd ? 'hidden' : value.saved ? 'on' : 'off');
      })
      .catch(() => {
        /* An offer only: the card works without it. */
      });
    return () => {
      alive = false;
    };
  }, [supported]);
  if (!supported || state === 'unknown' || state === 'hidden') return null;
  if (offer && (state === 'on' || (state === 'off' && putOff()))) return null;
  const run = async (task: () => Promise<unknown>, next: typeof state) => {
    setBusy(true);
    setError('');
    try {
      await task();
      setState(next);
    } catch (e) {
      if (!passkeyCancelled(e)) setError(errorText(e, lang));
    } finally {
      setBusy(false);
    }
  };
  const lock = lockName(ar);
  return (
    <section className="panel passkey-setup" aria-live="polite">
      {state === 'done' || state === 'on' ? (
        <>
          <h2>{ar ? 'كروتك بتفتح من أي متصفح' : 'Your cards open in any browser'}</h2>
          <p className="muted">
            {ar
              ? `اعمل سكان لأي محل، ولو المتصفح مش عارفك افتح بـ${lock}.`
              : `Scan any shop. If the browser does not know you, open with ${lock}.`}
          </p>
          {!offer && (
            <button
              className="text-button"
              disabled={busy}
              onClick={() => void run(removePasskeys, 'off')}
            >
              {ar ? 'اقفل الفتح ده' : 'Turn this off'}
            </button>
          )}
        </>
      ) : (
        <>
          <h2>{ar ? 'افتح كروتك من أي متصفح' : 'Open your cards in any browser'}</h2>
          <p className="muted">
            {ar
              ? `فعّلها مرة واحدة، وبعدها كروتك تفتح بـ${lock} من غير ما تسجّل تاني.`
              : `Turn it on once. After that your cards open with ${lock}, with no new sign-up.`}
          </p>
          <div className="form-actions">
            <button
              className="primary"
              disabled={busy}
              aria-busy={busy}
              onClick={() => void run(savePasskey, 'done')}
            >
              {ar ? 'فعّلها' : 'Turn on'}
            </button>
            {offer && (
              <button
                className="text-button"
                disabled={busy}
                onClick={() => {
                  try {
                    localStorage.setItem(LATER, String(Date.now()));
                  } catch {
                    /* Hidden for this visit only. */
                  }
                  setState('hidden');
                }}
              >
                {ar ? 'مش دلوقتي' : 'Not now'}
              </button>
            )}
          </div>
        </>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
