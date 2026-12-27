import { useEffect, useMemo, useRef, useState } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import type { PublicMerchantMenu as PublicMenuPayload } from '../../../../packages/contracts/src/merchant-menu.js';
import { api, ApiError } from '../api.js';
import { dropLanguageParam, keepLanguage, savedLanguage } from '../locale.js';
import { MenuEditor } from './menu/MenuEditor.js';
import { MenuView, type MenuCard } from './menu/MenuView.js';
import { trackMenu } from './menu/menu-track.js';
import { menuOrdering } from './menu/menu-order.js';

type SavedCard = {
  id: string;
  merchant_slug: string;
  threshold: number;
  balance: number;
  pending_rewards: number;
  earning_active: boolean;
};

/** The menu customers open from the QR, in the shop's own logo, colors and font. */
export function PublicMerchantMenu({ code }: { code: string }) {
  const [lang, setLang] = useState<Language>(() => {
    const linked = new URLSearchParams(location.search).get('lang');
    return linked === 'ar' || linked === 'en' ? linked : (savedLanguage() ?? 'ar');
  });
  const [data, setData] = useState<PublicMenuPayload | null>(null);
  const [card, setCard] = useState<MenuCard>();
  const [failure, setFailure] = useState<number>();
  const [attempt, retry] = useState(0);
  const [cardRun, reloadCard] = useState(0);
  const tracked = useRef(false);
  // The branch printed on the QR (?b=), or the one the customer picked on this phone.
  const branchKey = 'perks.menu-branch.' + code;
  const [branch, setBranch] = useState<string | undefined>(() => {
    const fromQr = new URLSearchParams(location.search).get('b');
    if (fromQr) return fromQr;
    try {
      return sessionStorage.getItem(branchKey) ?? undefined;
    } catch {
      return undefined;
    }
  });
  const chooseBranch = (id: string) => {
    setBranch(id);
    try {
      sessionStorage.setItem(branchKey, id);
    } catch {
      /* Private mode: kept until the page reloads. */
    }
  };
  useEffect(() => {
    let active = true;
    void api<PublicMenuPayload>(
      '/public/menus/' + encodeURIComponent(code),
      { workspace: 'shared', timeoutMs: 12000 },
      false,
    )
      .then((result) => {
        if (!active) return;
        setData(result);
        // One visit, however often the menu is loaded again while open.
        if (!tracked.current) trackMenu(code, { kind: 'open' });
        tracked.current = true;
      })
      .catch((error: unknown) => {
        if (active) setFailure(error instanceof ApiError ? error.status : 500);
      });
    return () => {
      active = false;
    };
  }, [code, attempt]);
  // A customer who already has this shop's card sees their own stamps. Anyone else (or a failed
  // request) simply sees the invitation.
  const slug = data?.loyalty?.slug;
  useEffect(() => {
    if (!slug) return;
    let active = true;
    void api<{ cards: SavedCard[] }>('/me/memberships', {
      workspace: 'customer',
      timeoutMs: 8000,
    })
      .then(({ cards }) => {
        const mine = cards.find((entry) => entry.merchant_slug === slug);
        if (active && mine && (mine.pending_rewards > 0 || mine.earning_active))
          setCard({
            id: mine.id,
            left: Math.max(1, mine.threshold - mine.balance),
            ready: mine.pending_rewards > 0,
          });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [slug, cardRun]);
  useEffect(() => {
    const root = document.documentElement;
    const previous = [root.lang, root.dir, document.title] as const;
    root.lang = lang;
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = data
      ? data.merchant.name + (lang === 'ar' ? ' · المنيو' : ' · Menu')
      : 'Perks';
    const fallback = document.getElementById('browser-fallback');
    if (fallback) fallback.hidden = true;
    root.dataset.nuqtaReady = 'true';
    return () => {
      [root.lang, root.dir, document.title] = previous;
    };
  }, [lang, data]);
  // A shop with ordering receives the order; one with a display menu has no order list at all.
  const sendsOrders = data?.ordering === true;
  const orders = useMemo(() => (sendsOrders ? menuOrdering(code) : undefined), [code, sendsOrders]);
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
          imageUrl={(id, small) => base + id + (small ? '?size=small' : '')}
          loyalty={data.loyalty}
          card={card}
          listKey={'perks.menu-list.' + code}
          live
          onEvent={(event) => trackMenu(code, event)}
          ordering={sendsOrders}
          orders={orders}
          branches={data.branches}
          branch={branch}
          chooseBranch={chooseBranch}
          // The order met a changed menu: load the live one again (the order list keeps its lines).
          onStale={() => retry((n) => n + 1)}
          onStamped={() => reloadCard((n) => n + 1)}
          logoUrl={
            data.merchant.logoAssetId
              ? '/api/v1/public/merchants/' +
                data.merchant.id +
                '/logos/' +
                data.merchant.logoAssetId
              : null
          }
          actions={
            <button
              type="button"
              lang={ar ? 'en' : 'ar'}
              aria-label={ar ? 'English' : 'العربية'}
              onClick={() => {
                const next = ar ? 'en' : 'ar';
                setLang(next);
                keepLanguage(next);
                dropLanguageParam();
              }}
            >
              {ar ? 'EN' : 'ع'}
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
  onOpenPlan,
}: {
  merchantId: string;
  lang: Language;
  onOpenBrand?: () => void;
  onOpenPlan?: () => void;
}) {
  return (
    <MenuEditor
      merchantId={merchantId}
      lang={lang}
      onOpenBrand={onOpenBrand}
      onOpenPlan={onOpenPlan}
    />
  );
}
