import { useEffect, useState } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import type { PublicMerchantMenu as PublicMenuPayload } from '../../../../packages/contracts/src/merchant-menu.js';
import { api, ApiError } from '../api.js';
import { menuText } from './merchant-menu-format.js';
import { MenuEditor } from './menu/MenuEditor.js';
import { MenuView } from './menu/MenuView.js';

/** The menu customers open from the QR, in the shop's own logo, colors and font. */
export function PublicMerchantMenu({ code }: { code: string }) {
  const [lang, setLang] = useState<Language>(() =>
    new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'ar',
  );
  const [data, setData] = useState<PublicMenuPayload | null>(null);
  const [failure, setFailure] = useState<number>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    void api<PublicMenuPayload>(
      '/public/menus/' + encodeURIComponent(code),
      { workspace: 'shared', timeoutMs: 12000 },
      false,
    )
      .then((result) => {
        if (active) setData(result);
      })
      .catch((error: unknown) => {
        if (active) setFailure(error instanceof ApiError ? error.status : 500);
      });
    return () => {
      active = false;
    };
  }, [code, attempt]);
  useEffect(() => {
    const root = document.documentElement;
    const previous = [root.lang, root.dir, document.title] as const;
    root.lang = lang;
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = data
      ? (menuText(data.menu.title, lang) || data.merchant.name) + ' · ' + data.merchant.name
      : 'Perks';
    const fallback = document.getElementById('browser-fallback');
    if (fallback) fallback.hidden = true;
    root.dataset.nuqtaReady = 'true';
    return () => {
      [root.lang, root.dir, document.title] = previous;
    };
  }, [lang, data]);
  const ar = lang === 'ar';
  const missing = failure === 404 || failure === 400 || failure === 422;
  const base = '/api/v1/public/menus/' + encodeURIComponent(code) + '/images/';
  return (
    <main className="public-merchant-menu" dir={ar ? 'rtl' : 'ltr'}>
      {data ? (
        <MenuView
          menu={data.menu}
          lang={lang}
          brand={data.merchant}
          imageUrl={(id) => base + id}
          logoUrl={
            data.merchant.logoAssetId
              ? '/api/v1/public/merchants/' +
                data.merchant.id +
                '/logos/' +
                data.merchant.logoAssetId
              : null
          }
          actions={
            <button type="button" lang={ar ? 'en' : 'ar'} onClick={() => setLang(ar ? 'en' : 'ar')}>
              {ar ? 'English' : 'العربية'}
            </button>
          }
        />
      ) : failure !== undefined ? (
        <div role="alert" className="notice error">
          <p>
            {missing
              ? ar
                ? 'المنيو ده مش متاح دلوقتي.'
                : 'This menu is not available right now.'
              : ar
                ? 'تعذّر تحميل المنيو.'
                : 'The menu could not be loaded.'}
          </p>
          {!missing && (
            <button
              type="button"
              className="secondary small"
              onClick={() => {
                setFailure(undefined);
                retry(attempt + 1);
              }}
            >
              {ar ? 'حاول تاني' : 'Try again'}
            </button>
          )}
        </div>
      ) : (
        <p role="status">{ar ? 'المنيو بيتحمّل…' : 'Loading menu…'}</p>
      )}
    </main>
  );
}

export function MerchantMenuEditor({
  merchantId,
  lang,
  onOpenBrand,
}: {
  merchantId: string;
  lang: Language;
  onOpenBrand?: () => void;
}) {
  return <MenuEditor merchantId={merchantId} lang={lang} onOpenBrand={onOpenBrand} />;
}
