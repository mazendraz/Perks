import { useState } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import { api, errorText } from '../api.js';
import { EmailTypoHint } from './EmailTypoHint.js';

/** An owner who signed up with a phone only can add an email, so a lost password can be recovered. */
export function AddEmail({ lang, refresh }: { lang: Language; refresh: () => Promise<void> }) {
  const ar = lang === 'ar';
  const [email, setEmail] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <section className="panel">
      <h2>{ar ? 'ضيف إيميل لحسابك' : 'Add an email'}</h2>
      <p className="muted">
        {ar
          ? 'من غيره مش هتقدر ترجّع الباسورد لوحدك لو نسيته. راجعه كويس قبل ما تحفظ.'
          : 'Without one you cannot reset a forgotten password yourself. Check it before saving.'}
      </p>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError('');
          try {
            await api('/me/email', { method: 'POST', body: { email } });
            await refresh();
          } catch (e) {
            setError(errorText(e, lang));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          {ar ? 'الإيميل' : 'Email'}
          <input
            type="email"
            dir="ltr"
            autoComplete="email"
            maxLength={254}
            required
            value={email}
            onChange={(e) => setEmail(e.target.value.trim())}
          />
          <EmailTypoHint email={email} lang={lang} onUse={setEmail} />
        </label>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy} aria-busy={busy}>
          {ar ? 'احفظ الإيميل' : 'Save email'}
        </button>
      </form>
    </section>
  );
}
