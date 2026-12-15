import { useEffect, useState } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import { initialLanguage } from '../locale.js';

/**
 * A link that leads nowhere: an unknown page, or a menu link that is not a real menu code
 * (a damaged or mistyped QR). It says so plainly instead of showing the staff sign-in.
 */
export function NotFound({ kind }: { kind: 'page' | 'menu' }) {
  const [lang, setLang] = useState<Language>(initialLanguage);
  const ar = lang === 'ar';
  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = ar ? 'rtl' : 'ltr';
    document.title =
      (kind === 'menu' ? (ar ? 'المنيو' : 'Menu') : ar ? 'مش موجود' : 'Not found') + ' · Perks';
    const fallback = document.getElementById('browser-fallback');
    if (fallback) fallback.hidden = true;
    root.dataset.nuqtaReady = 'true';
  }, [lang, ar, kind]);
  return (
    <main className="not-found" dir={ar ? 'rtl' : 'ltr'}>
      <div className="panel">
        <h1>
          {kind === 'menu'
            ? ar
              ? 'رابط المنيو ده مش شغال'
              : 'This menu link does not work'
            : ar
              ? 'الصفحة دي مش موجودة'
              : 'This page does not exist'}
        </h1>
        <p className="muted">
          {kind === 'menu'
            ? ar
              ? 'امسح كود QR المنيو اللي في المحل تاني، أو اطلب الرابط من الكاشير.'
              : 'Scan the menu QR code in the shop again, or ask the cashier for the link.'
            : ar
              ? 'ممكن يكون الرابط ناقص أو اتغيّر.'
              : 'The link may be incomplete or may have changed.'}
        </p>
        <div className="not-found-actions">
          {kind === 'page' && (
            <a className="button" href="/">
              {ar ? 'الصفحة الرئيسية' : 'Home page'}
            </a>
          )}
          <button
            type="button"
            className="secondary small"
            onClick={() => setLang(ar ? 'en' : 'ar')}
          >
            {ar ? 'English' : 'العربية'}
          </button>
        </div>
      </div>
    </main>
  );
}
