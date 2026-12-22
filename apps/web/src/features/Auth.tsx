import { useEffect, useState, type FormEvent } from 'react';
import type { Language, CardData } from '../../../../packages/contracts/src/index.js';
import { LoyaltyCard } from '../../../../packages/ui/src/LoyaltyCard.js';
import { Icon } from '../../../../packages/ui/src/Icon.js';
import { api, ApiError, errorText, setCsrf } from '../api.js';
import { addressValue, SocialButtons, useSocialAnswer } from './SocialSignIn.js';
import { PasswordField } from '../controls/PasswordField.js';
import { portalInfo, type Portal } from '../portals.js';

const sample: CardData = {
  id: 'login-preview',
  merchant_id: 'preview',
  merchant_name: 'MORNING CLUB',
  alias: 'NOUR AHMED',
  program_name: 'A little ritual. A lovely reward.',
  threshold: 6,
  balance: 4,
  primary_color: '#173d37',
  accent_color: '#ddd3a7',
  surface_color: '#f5f1e7',
  template: 'classic',
  reward_title: 'Your next coffee, on us.',
  revision: 1,
  cycle_number: 1,
};
type Mail = { id: string; to: string; link?: string };
export function Login({
  lang,
  onSuccess,
  invited = false,
  portal,
}: {
  lang: Language;
  onSuccess: (portal?: Portal) => Promise<void>;
  invited?: boolean;
  portal?: Portal;
}) {
  const ar = lang === 'ar',
    [mode, setMode] = useState<'login' | 'reset'>(() =>
      addressValue('reset') !== null ? 'reset' : 'login',
    ),
    [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [visible, setVisible] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [sent, setSent] = useState(false),
    [local, setLocal] = useState(false),
    [mails, setMails] = useState<Mail[] | null>(null);
  const social = useSocialAnswer(lang);
  useEffect(() => {
    void api<{ localMailAvailable: boolean }>('/auth/config')
      .then((config) =>
        setLocal(
          config.localMailAvailable && new URLSearchParams(location.search).get('dev') === '1',
        ),
      )
      .catch(() => {});
  }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'reset') {
        await api('/auth/password/reset-request', { method: 'POST', body: { email } });
        setSent(true);
      } else {
        const result = await api<{ csrfToken: string; portal?: Portal }>('/auth/login', {
          method: 'POST',
          body: { email, password },
        });
        setCsrf(result.csrfToken);
        setPassword('');
        await onSuccess(result.portal);
      }
    } catch (error) {
      setError(errorText(error, lang));
    } finally {
      setBusy(false);
    }
  };
  const switchMode = (next: typeof mode) => {
    setMode(next);
    setError('');
    setSent(false);
    setPassword('');
  };
  return (
    <main id="main" className="auth-layout">
      <section className="auth-story">
        <div className="auth-story-top">
          <span className="eyebrow">
            {ar ? 'Perks' : 'PERKS'} /{' '}
            {portal ? portalInfo[portal][lang] : ar ? 'كروت ولاء' : 'LOYALTY'}
          </span>
          <span className="auth-edition">
            {ar ? 'زيارات حلوة. وعلاقات بتكمّل.' : 'GOOD VISITS. GREAT RELATIONSHIPS.'}
          </span>
        </div>
        <h1>
          {portal === 'platform' ? (
            ar ? (
              'كل المحلات. رؤية واضحة.'
            ) : (
              'Every business. A clear view.'
            )
          ) : portal === 'cashier' ? (
            ar ? (
              'زيارة، ختم، ومكافأة.'
            ) : (
              'A visit. A stamp. A reward.'
            )
          ) : ar ? (
            <>
              زيارة حلوة.
              <br />
              وعلاقة <em>بتكمّل.</em>
            </>
          ) : (
            <>
              A good visit.
              <br />
              An even better <em>return.</em>
            </>
          )}
        </h1>
        <p>
          {portal
            ? portalInfo[portal][ar ? 'hintAr' : 'hintEn']
            : ar
              ? 'من أول ختم لحد المكافأة اللي ترجع عميلك. تجربة ولاء تشبه نشاطك، وتفضل معاه.'
              : 'From the first stamp to a reason to return. A loyalty experience with your name on it.'}
        </p>
        {portal === 'platform' || portal === 'cashier' ? (
          <div className="auth-role-story">
            <Icon name={portalInfo[portal].icon} size={68} />
            <strong>{portalInfo[portal][lang]}</strong>
            <span>{ar ? 'خطوات واضحة. تركيز على شغلك.' : 'Clear steps. Focus on your work.'}</span>
          </div>
        ) : (
          <div className="auth-card-stage">
            <div className="auth-card-back" aria-hidden="true" />
            <LoyaltyCard
              card={
                ar
                  ? {
                      ...sample,
                      merchant_name: 'نادي الصباح',
                      alias: 'نور أحمد',
                      program_name: 'زيارة حلوة ومكافأة أحلى.',
                      reward_title: 'قهوتك الجاية علينا.',
                    }
                  : sample
              }
              lang={lang}
            />
            <div className="auth-card-caption">
              <span className="caption-dot" />
              {ar ? 'كارت واحد. زيارات أكتر.' : 'ONE CARD. MORE REASONS TO RETURN.'}
            </div>
          </div>
        )}
        <div className="auth-story-foot">
          <span>
            01 — 02 — 03 — <b>{ar ? 'أقرب للمكافأة' : 'Closer to your reward'}</b>
          </span>
          <span>{ar ? 'معاك في كل زيارة.' : 'MADE FOR YOUR EVERYDAY.'}</span>
        </div>
      </section>

      <section className="auth-form-side">
        <div className="auth-form-wrap">
          <span className="eyebrow">
            {portal
              ? (ar ? 'دخول ' : 'SIGN IN / ') + portalInfo[portal][lang]
              : invited
                ? ar
                  ? 'أهلًا بيك في الفريق'
                  : 'WELCOME TO THE TEAM'
                : ar
                  ? 'أهلًا بيك في Perks'
                  : 'WELCOME TO PERKS'}
          </span>
          <h2>
            {mode === 'reset'
              ? ar
                ? 'نرجّعك لحسابك.'
                : 'Back to your account.'
              : ar
                ? 'حلو إنك رجعت.'
                : 'Good to have you back.'}
          </h2>
          <p className="auth-description">
            {mode === 'reset'
              ? ar
                ? 'اكتب بريدك وهنبعت لك رابط تعيين باسورد جديد.'
                : 'Enter your email for a link to choose a new password.'
              : ar
                ? 'ادخل برقمك أو إيميلك وباسوردك. هنفتح لك مساحة حسابك تلقائيًا.'
                : 'Sign in with your number or email and password. Your account opens the right workspace automatically.'}
          </p>
          {social && !error && (
            <p role="alert" className="notice error">
              {social.text}
            </p>
          )}
          {/* The till and the Perks team sign in with an email and password. */}
          {mode === 'login' && !invited && portal !== 'cashier' && portal !== 'platform' && (
            <SocialButtons lang={lang} />
          )}
          <form onSubmit={(event) => void submit(event)}>
            <label>
              {mode === 'reset'
                ? ar
                  ? 'البريد الإلكتروني'
                  : 'Email'
                : ar
                  ? 'رقم الموبايل أو الإيميل'
                  : 'Mobile number or email'}
              <input
                required
                type={mode === 'reset' ? 'email' : 'text'}
                autoCapitalize="none"
                spellCheck={false}
                autoComplete="username"
                dir="ltr"
                value={email}
                onChange={(event) => setEmail(event.target.value.trim())}
                placeholder={mode === 'reset' ? 'you@company.com' : undefined}
              />
            </label>
            {mode === 'login' && (
              <label>
                {ar ? 'كلمة المرور' : 'Password'}
                <div className="password-control">
                  <input
                    aria-label={ar ? 'كلمة المرور' : 'Password'}
                    required
                    type={visible ? 'text' : 'password'}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete="current-password"
                    maxLength={128}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    dir="ltr"
                  />
                  <button
                    type="button"
                    className="password-reveal"
                    aria-label={
                      ar
                        ? visible
                          ? 'إخفاء كلمة المرور'
                          : 'إظهار كلمة المرور'
                        : visible
                          ? 'Hide password'
                          : 'Show password'
                    }
                    onClick={() => setVisible(!visible)}
                  >
                    <Icon name={visible ? 'eyeOff' : 'eye'} size={19} />
                  </button>
                </div>
              </label>
            )}
            {error && (
              <p role="alert" className="error-text">
                {error}
              </p>
            )}
            {sent && (
              <p role="status" className="notice success">
                {ar
                  ? 'لو البريد مسجل، هنبعتلك رابط استعادة الحساب.'
                  : 'If the account exists, a recovery link is on its way.'}
              </p>
            )}
            <button className="primary auth-submit" disabled={busy} aria-busy={busy}>
              {busy
                ? ar
                  ? 'لحظة…'
                  : 'Please wait…'
                : mode === 'reset'
                  ? ar
                    ? 'ابعت رابط الاستعادة'
                    : 'Send recovery link'
                  : ar
                    ? 'دخول'
                    : 'Sign in'}
              <span aria-hidden="true">{ar ? '←' : '→'}</span>
            </button>
          </form>
          {mode === 'reset' && (
            <p className="muted">
              {ar ? 'سجّلت برقمك من غير إيميل؟ ' : 'Signed up with your number and no email? '}
              <a href="https://wa.me/201006111380" target="_blank" rel="noopener noreferrer">
                {ar ? 'كلّمنا على واتساب ونرجّعلك الحساب' : 'Message us on WhatsApp to get back in'}
              </a>
            </p>
          )}
          <div className="auth-switch">
            <button
              className="text-button"
              onClick={() => switchMode(mode === 'login' ? 'reset' : 'login')}
            >
              {mode === 'login'
                ? ar
                  ? 'نسيت كلمة المرور؟'
                  : 'Forgot password?'
                : ar
                  ? 'عندك حساب؟ سجّل دخول'
                  : 'Already have an account? Sign in'}
            </button>
          </div>
          {local && (
            <details className="local-inbox">
              <summary>
                {ar
                  ? 'بريد التجربة: الدعوات واستعادة الحساب'
                  : 'Test inbox: invitations and account recovery'}
              </summary>
              <button
                className="text-button"
                onClick={() =>
                  void api<{ messages: Mail[] }>('/local/mail')
                    .then((r) => setMails(r.messages))
                    .catch((e) => setError(errorText(e, lang)))
                }
              >
                {ar ? 'افتح البريد المحلي' : 'Open local mailbox'}
              </button>
              {mails && (
                <div className="mailbox">
                  {mails
                    .filter(
                      (m) =>
                        m.link?.startsWith(location.origin + '/invite/') ||
                        m.link?.startsWith(location.origin + '/reset-password/'),
                    )
                    .map((m) => (
                      <div key={m.id}>
                        <bdi>{m.to}</bdi>
                        <a href={m.link}>
                          {m.link?.includes('/invite/')
                            ? ar
                              ? 'افتح الدعوة'
                              : 'Open invitation'
                            : ar
                              ? 'اختار باسورد جديد'
                              : 'Choose a new password'}
                        </a>
                      </div>
                    ))}
                </div>
              )}
            </details>
          )}

          <div className="auth-trust">
            <Icon name="shield" size={18} />
            {ar
              ? 'مساحتك، فريقك، وعملاؤك. كل واحد بصلاحيته.'
              : 'Your workspace. The right access for everyone.'}
          </div>
        </div>
      </section>
    </main>
  );
}
export function ResetPassword({ token, lang }: { token: string; lang: Language }) {
  // The welcome email of a new shop owner opens this page with ?welcome=1: same form, first-time copy.
  const welcome = new URLSearchParams(location.search).has('welcome');
  const ar = lang === 'ar',
    [password, setPassword] = useState(''),
    [confirm, setConfirm] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [expired, setExpired] = useState(false),
    [done, setDone] = useState(false);
  return (
    <main id="main" className="auth-reset">
      <section className="panel">
        <span className="eyebrow">{ar ? 'حساب Perks' : 'Perks account'}</span>
        <h1>
          {welcome
            ? ar
              ? 'اختار باسورد لحسابك'
              : 'Choose a password for your account'
            : ar
              ? 'باسورد جديد. بداية سهلة.'
              : 'A fresh password.'}
        </h1>
        {welcome && !done && (
          <p className="muted">
            {ar
              ? 'دي آخر خطوة في التسجيل. بعدها هتدخل على طول تجهّز محلك.'
              : 'This is the last sign-up step. Next you go straight to setting up your shop.'}
          </p>
        )}
        {done ? (
          <>
            <p role="status">
              {ar
                ? 'اتحفظ الباسورد الجديد. ادخل بيه دلوقتي.'
                : 'Password saved. Sign in with it now.'}
            </p>
            <button
              className="primary"
              onClick={() => {
                setCsrf('');
                location.assign('/login');
              }}
            >
              {ar ? 'تسجيل الدخول' : 'Sign in'}
            </button>
          </>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (password !== confirm) {
                setError(ar ? 'كلمتا المرور مش متطابقين.' : 'Passwords do not match.');
                return;
              }
              setBusy(true);
              setError('');
              try {
                const result = await api<{ onboarding: boolean; csrfToken?: string }>(
                  '/auth/password/reset',
                  { method: 'POST', body: { token, password } },
                );
                // A new shop owner is already signed in: carry on with the shop setup.
                if (result.onboarding && result.csrfToken) {
                  setCsrf(result.csrfToken);
                  location.assign('/onboarding');
                  return;
                }
                setDone(true);
                setPassword('');
                setConfirm('');
              } catch (e) {
                setError(errorText(e, lang));
                setExpired(e instanceof ApiError && e.code === 'RESET_LINK_INVALID');
              } finally {
                setBusy(false);
              }
            }}
          >
            <PasswordField
              label={
                welcome
                  ? ar
                    ? 'كلمة المرور'
                    : 'Password'
                  : ar
                    ? 'كلمة المرور الجديدة'
                    : 'New password'
              }
              lang={lang}
              required
              autoComplete="new-password"
              minLength={10}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              rule="new"
            />
            <PasswordField
              label={ar ? 'تأكيد كلمة المرور' : 'Confirm password'}
              lang={lang}
              required
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              rule={{ matches: password }}
            />
            {error && (
              <p role="alert" className="error-text">
                {error}
                {/* The link may have expired, or already set the password: offer both ways on. */}
                {expired && welcome && (
                  <>
                    {' '}
                    {ar ? 'لو لسه ماختارتش باسورد، ' : 'Not chosen a password yet? '}
                    <a href="/onboarding/signup">{ar ? 'سجّل من جديد' : 'Sign up again'}</a>
                    {ar ? '. ولو اخترته قبل كده، ' : '. Already chose one? '}
                    <a href="/login">{ar ? 'سجّل دخول' : 'Sign in'}</a>.
                  </>
                )}
              </p>
            )}
            <button className="primary" disabled={busy} aria-busy={busy}>
              {welcome
                ? ar
                  ? 'احفظ وكمّل تجهيز المحل'
                  : 'Save and set up your shop'
                : ar
                  ? 'حفظ كلمة المرور'
                  : 'Save password'}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
export function PasswordSettings({
  lang,
  refresh,
  forced = false,
}: {
  lang: Language;
  refresh: () => Promise<void>;
  // Security M4: shown open, with an explanation, when the current password was set by someone else.
  forced?: boolean;
}) {
  const ar = lang === 'ar',
    [current, setCurrent] = useState(''),
    [password, setPassword] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState('');
  return (
    <details className="panel password-settings" open={forced || undefined}>
      <summary>{ar ? 'تغيير كلمة المرور' : 'Change password'}</summary>
      {forced && (
        <p className="notice" role="status">
          {ar
            ? 'الباسورد ده اتعمل لك من الإدارة. اختار باسورد خاص بيك علشان تكمّل.'
            : 'This password was set for you by an administrator. Choose your own password to continue.'}
        </p>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          setMessage('');
          try {
            const r = await api<{ csrfToken: string }>('/auth/password/change', {
              method: 'POST',
              body: { currentPassword: current, password },
            });
            setCsrf(r.csrfToken);
            await refresh();
            setCurrent('');
            setPassword('');
            setMessage(
              ar
                ? 'اتغير الباسورد واتقفلت الجلسات القديمة.'
                : 'Password changed. Other sessions signed out.',
            );
          } catch (e) {
            setError(errorText(e, lang));
          } finally {
            setBusy(false);
          }
        }}
      >
        <PasswordField
          label={ar ? 'كلمة المرور الحالية' : 'Current password'}
          lang={lang}
          required
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
        <PasswordField
          label={ar ? 'كلمة المرور الجديدة' : 'New password'}
          lang={lang}
          required
          autoComplete="new-password"
          minLength={10}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          rule="new"
        />
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="notice success">
            {message}
          </p>
        )}
        <button className="primary" disabled={busy} aria-busy={busy}>
          {ar ? 'حفظ الباسورد' : 'Save password'}
        </button>
      </form>
    </details>
  );
}
