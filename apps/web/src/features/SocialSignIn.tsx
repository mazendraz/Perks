import { useEffect, useState, type FormEvent } from 'react';
import { FcGoogle } from 'react-icons/fc';
import { FaApple } from 'react-icons/fa6';
import type { Language } from '../../../../packages/contracts/src/index.js';
import { api, ApiError, errorText, setCsrf } from '../api.js';
import { PasswordField } from '../controls/PasswordField.js';
import { latinDigits } from '../digit-input.js';

export type SocialProvider = 'google' | 'apple';
const names: Record<SocialProvider, [ar: string, en: string]> = {
  google: ['جوجل', 'Google'],
  apple: ['أبل', 'Apple'],
};
/** A value from the page's address; null where there is no page (rendered on the server). */
export const addressValue = (name: string) =>
  typeof location === 'undefined' ? null : new URLSearchParams(location.search).get(name);
const ProviderIcon = ({ provider }: { provider: SocialProvider }) =>
  provider === 'google' ? <FcGoogle size={22} aria-hidden /> : <FaApple size={22} aria-hidden />;

/** "Continue with Google / Apple" for shop owners; nothing until the server has the keys. */
export function SocialButtons({ lang }: { lang: Language }) {
  const ar = lang === 'ar';
  const [offered, setOffered] = useState<SocialProvider[]>([]);
  useEffect(() => {
    let active = true;
    void api<{ social?: SocialProvider[] }>('/auth/config')
      .then((config) => active && setOffered(config.social ?? []))
      .catch(() => {
        /* The phone and password form is always there. */
      });
    return () => {
      active = false;
    };
  }, []);
  if (!offered.length) return null;
  return (
    <div className="social-sign-in">
      {offered.map((provider) => (
        <a
          key={provider}
          className={'social-button ' + provider}
          href={'/api/v1/auth/social/' + provider + '/start?lang=' + lang}
        >
          <ProviderIcon provider={provider} />
          {(ar ? 'كمّل بحساب ' : 'Continue with ') + names[provider][ar ? 0 : 1]}
        </a>
      ))}
      <p className="social-or">
        <span>{ar ? 'أو برقم الموبايل' : 'or with your mobile number'}</span>
      </p>
    </div>
  );
}

/** What went wrong at Google or Apple, carried back in the address; read once, then cleaned. */
export function useSocialAnswer(lang: Language) {
  const [answer] = useState(() => addressValue('social'));
  useEffect(() => {
    if (!answer) return;
    const url = new URL(location.href);
    url.searchParams.delete('social');
    history.replaceState(history.state, '', url);
  }, [answer]);
  const ar = lang === 'ar';
  const texts: Record<string, { ok?: boolean; ar: string; en: string }> = {
    linked: {
      ok: true,
      ar: 'اتربط. المرة الجاية ادخل بيه على طول.',
      en: 'Connected. Use it to sign in next time.',
    },
    used: {
      ar: 'الحساب ده مربوط بحساب Perks تاني.',
      en: 'That account is already connected to another Perks account.',
    },
    expired: { ar: 'المحاولة خلص وقتها. جرّب تاني.', en: 'That took too long. Try again.' },
    failed: {
      ar: 'ماقدرناش نتأكد من الحساب. جرّب تاني، أو ادخل برقمك وباسوردك.',
      en: 'We could not confirm that account. Try again, or use your number and password.',
    },
    blocked: {
      ar: 'الدخول بجوجل وأبل لأصحاب المحلات بس. ادخل بالإيميل والباسورد.',
      en: 'Google and Apple sign-in is for shop owners. Use your email and password.',
    },
  };
  const found = answer ? texts[answer] : undefined;
  return found ? { ok: !!found.ok, text: ar ? found.ar : found.en } : null;
}

type Pending = {
  provider: SocialProvider;
  name: string | null;
  email: string | null;
  needs: 'password' | 'phone';
};

/**
 * The first visit with Google or Apple: a new owner leaves a phone number, and one who already has
 * an account types its password once so the two become one.
 */
export function SocialSignup({ lang }: { lang: Language }) {
  const ar = lang === 'ar';
  const [pending, setPending] = useState<Pending | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  // The number belongs to an account that already exists: join it instead of opening another.
  const [joinPhone, setJoinPhone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let active = true;
    void api<Pending>('/auth/social/pending', { workspace: 'shared' })
      .then((next) => {
        if (!active) return;
        setPending(next);
        setName(next.name ?? '');
      })
      .catch((failure: unknown) => active && setError(failure));
    return () => {
      active = false;
    };
  }, []);
  const joining = joinPhone || pending?.needs === 'password';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ csrfToken?: string; next: string }>(
        '/auth/social/' + (joining ? 'join' : 'complete'),
        {
          method: 'POST',
          workspace: 'shared',
          body: joining ? { password, ...(joinPhone ? { phone } : {}) } : { name, phone },
        },
      );
      if (result.csrfToken) setCsrf(result.csrfToken);
      location.assign(result.next);
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'PHONE_ALREADY_REGISTERED')
        setJoinPhone(true);
      else setError(failure);
      setBusy(false);
    }
  }
  const provider = pending ? names[pending.provider][ar ? 0 : 1] : '';
  return (
    <main id="main" className="auth-reset">
      <section className="panel" aria-labelledby="social-signup-title">
        <h1 id="social-signup-title">
          {joining
            ? ar
              ? 'عندك حساب بالفعل'
              : 'You already have an account'
            : ar
              ? 'خطوة واحدة ونبدأ'
              : 'One step left'}
        </h1>
        {error != null && !pending ? (
          <>
            <p className="notice error" role="alert">
              {errorText(error, lang)}
            </p>
            <a className="primary" href="/login">
              {ar ? 'ارجع للدخول' : 'Back to sign-in'}
            </a>
          </>
        ) : !pending ? (
          <p role="status">{ar ? 'لحظة…' : 'One moment…'}</p>
        ) : (
          <>
            <p className="muted">
              {joining
                ? ar
                  ? `اكتب باسورد حسابك مرة واحدة ونربطه بـ${provider}. بعدها هتدخل بدوسة.`
                  : `Type your account’s password once to connect it to ${provider}. After that it is one tap.`
                : ar
                  ? 'محتاجين رقم موبايلك عشان نقدر نكلمك بخصوص محلك.'
                  : 'We need your mobile number so we can reach you about your shop.'}
            </p>
            <form onSubmit={submit} aria-busy={busy}>
              {joining ? (
                <>
                  <p>
                    <bdi dir="ltr">
                      <strong>{joinPhone ? phone : pending.email}</strong>
                    </bdi>
                  </p>
                  <PasswordField
                    label={ar ? 'كلمة المرور' : 'Password'}
                    lang={lang}
                    required
                    autoFocus
                    autoComplete="current-password"
                    disabled={busy}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </>
              ) : (
                <>
                  <label>
                    {ar ? 'اسمك' : 'Your name'}
                    <input
                      autoComplete="name"
                      minLength={2}
                      maxLength={120}
                      required
                      disabled={busy}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <label>
                    {ar ? 'رقم موبايلك' : 'Your mobile number'}
                    <input
                      type="tel"
                      dir="ltr"
                      autoComplete="tel"
                      inputMode="tel"
                      placeholder="01xxxxxxxxx"
                      maxLength={24}
                      required
                      disabled={busy}
                      value={phone}
                      onChange={(e) => setPhone(latinDigits(e.target.value))}
                    />
                  </label>
                </>
              )}
              {error != null && (
                <p className="notice error" role="alert">
                  {errorText(error, lang)}
                </p>
              )}
              <div className="form-actions">
                <button className="primary" disabled={busy} aria-busy={busy}>
                  {joining
                    ? ar
                      ? 'اربط وادخل'
                      : 'Connect and sign in'
                    : ar
                      ? 'جهّز محلك'
                      : 'Set up your shop'}
                </button>
                {joinPhone && (
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() => {
                      setJoinPhone(false);
                      setPassword('');
                      setError(null);
                    }}
                  >
                    {ar ? 'غيّر الرقم' : 'Change number'}
                  </button>
                )}
              </div>
              {joining ? (
                <p className="muted small-print">
                  {ar ? 'مش فاكر الباسورد؟ ' : 'Forgot the password? '}
                  <a href="/login?reset=1">{ar ? 'اعمل واحد جديد' : 'Set a new one'}</a>
                </p>
              ) : (
                <p className="muted small-print">
                  {ar ? 'بالتسجيل إنت موافق على ' : 'By signing up you agree to the '}
                  <a href={'/terms?lang=' + lang}>{ar ? 'الشروط' : 'Terms'}</a>
                  {ar ? ' و' : ' and '}
                  <a href={'/privacy?lang=' + lang}>{ar ? 'سياسة الخصوصية' : 'Privacy policy'}</a>.
                </p>
              )}
            </form>
          </>
        )}
      </section>
    </main>
  );
}

type Methods = {
  password: boolean;
  offered: SocialProvider[];
  linked: { provider: SocialProvider; email: string | null }[];
};
/** "My account": what this owner signs in with. The password form shows only once there is one. */
export function SignInMethods({
  lang,
  children,
}: {
  lang: Language;
  /** The change-password form. */
  children: React.ReactNode;
}) {
  const ar = lang === 'ar';
  const answer = useSocialAnswer(lang);
  const [methods, setMethods] = useState<Methods | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void api<Methods>('/me/sign-in-methods')
      .then((next) => active && setMethods(next))
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, []);
  const act = async (work: () => Promise<Methods | void>) => {
    setBusy(true);
    setError('');
    try {
      const next = await work();
      if (next) setMethods(next);
    } catch (e) {
      setError(errorText(e, lang));
    } finally {
      setBusy(false);
    }
  };
  if (!methods) return failed ? <>{children}</> : null;
  const shown = [
    ...new Set([...methods.offered, ...methods.linked.map((entry) => entry.provider)]),
  ];
  return (
    <>
      {shown.length > 0 && (
        <section className="panel sign-in-methods" aria-labelledby="sign-in-methods-title">
          <h2 id="sign-in-methods-title">
            {ar ? 'الدخول بجوجل وأبل' : 'Google and Apple sign-in'}
          </h2>
          {answer && (
            <p className={'notice ' + (answer.ok ? 'success' : 'error')} role="status">
              {answer.text}
            </p>
          )}
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <ul>
            {shown.map((provider) => {
              const linked = methods.linked.find((entry) => entry.provider === provider);
              return (
                <li key={provider}>
                  <ProviderIcon provider={provider} />
                  <span>
                    <strong>{names[provider][ar ? 0 : 1]}</strong>
                    <small>
                      {linked ? (
                        <bdi>{linked.email ?? (ar ? 'مربوط' : 'Connected')}</bdi>
                      ) : ar ? (
                        'مش مربوط'
                      ) : (
                        'Not connected'
                      )}
                    </small>
                  </span>
                  <button
                    type="button"
                    className={linked ? 'text-button' : 'secondary small'}
                    disabled={busy}
                    onClick={() =>
                      void act(async () => {
                        if (linked)
                          return api<Methods>('/me/sign-in-methods/' + provider, {
                            method: 'DELETE',
                          });
                        const { url } = await api<{ url: string }>(
                          '/auth/social/' + provider + '/connect',
                          { method: 'POST', body: {} },
                        );
                        location.assign(url);
                      })
                    }
                  >
                    {linked ? (ar ? 'فك الربط' : 'Disconnect') : ar ? 'اربط' : 'Connect'}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {methods.password ? (
        children
      ) : (
        <section className="panel">
          <h2>{ar ? 'اعمل باسورد كمان' : 'Add a password too'}</h2>
          <p className="muted">
            {ar
              ? 'اختياري. بيخليك تدخل برقم موبايلك من أي جهاز.'
              : 'Optional. It lets you sign in with your mobile number on any device.'}
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void act(async () => {
                const next = await api<Methods>('/auth/password/set', {
                  method: 'POST',
                  body: { password },
                });
                setPassword('');
                return next;
              });
            }}
          >
            <PasswordField
              label={ar ? 'كلمة المرور' : 'Password'}
              lang={lang}
              required
              minLength={10}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              rule="new"
            />
            <button className="primary" disabled={busy} aria-busy={busy}>
              {ar ? 'احفظ الباسورد' : 'Save password'}
            </button>
          </form>
        </section>
      )}
    </>
  );
}
