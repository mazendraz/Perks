import { useEffect, useState } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import { Icon } from '../../../../packages/ui/src/Icon.js';
import { api } from '../api.js';
import { portalAssetUrl } from '../portals.js';
import { useMenuSummary } from './MenuGlance.js';

/** The codes a customer scans at the counter, side by side: the menu and the loyalty card. */
export function CounterCodes({
  merchantId,
  branch,
  lang,
  hasMenu,
  hasCard,
}: {
  merchantId: string;
  branch: string;
  lang: Language;
  hasMenu: boolean;
  hasCard: boolean;
}) {
  const ar = lang === 'ar',
    menu = useMenuSummary(merchantId, hasMenu),
    // Undefined while loading; null when the owner made no code for this branch yet.
    [placement, setPlacement] = useState<string | null>();
  useEffect(() => {
    setPlacement(undefined);
    if (!hasCard || !branch) return;
    let active = true;
    api<{ placementId: string | null }>(
      '/merchants/' + merchantId + '/branches/' + branch + '/card-code',
    )
      .then((r) => {
        if (active) setPlacement(r.placementId);
      })
      .catch(() => {
        /* The codes are extra; the counter works without them. */
      });
    return () => {
      active = false;
    };
  }, [merchantId, branch, hasCard]);
  const menuCode = menu?.published && menu.code;
  if (!menuCode && !menu && placement === undefined) return null;
  const code = (src: string, alt: string, title: string, text: string) => (
    <figure className="counter-code">
      <img className="menu-glance-qr" src={src} alt={alt} width={190} height={190} />
      <figcaption>
        <strong>{title}</strong>
        <small className="muted">{text}</small>
      </figcaption>
    </figure>
  );
  return (
    <section
      id="counter-codes"
      className="panel counter-codes"
      data-guide="cashier-menu"
      aria-labelledby="counter-codes-heading"
      tabIndex={-1}
    >
      <h2 id="counter-codes-heading">
        <Icon name="qr" size={20} /> {ar ? 'أكواد الزبون' : 'Customer codes'}
      </h2>
      <div className="counter-codes-row">
        {menuCode &&
          code(
            '/api/v1/public/menus/' + menuCode + '/qr',
            ar ? 'QR المنيو' : 'Menu QR code',
            ar ? 'المنيو' : 'Menu',
            ar ? 'يشوف الأصناف والأسعار.' : 'See the items and prices.',
          )}
        {placement &&
          code(
            portalAssetUrl(
              '/api/v1/merchants/' + merchantId + '/placements/' + placement + '/qr?preview=1',
            ),
            ar ? 'QR كارت الولاء' : 'Loyalty card QR code',
            ar ? 'كارت الولاء' : 'Loyalty card',
            ar ? 'ياخد كارت أو يطلب ختم.' : 'Get a card or ask for a stamp.',
          )}
      </div>
      {hasMenu && menu && !menuCode && (
        <p className="muted">
          {ar ? 'المنيو لسه مانزلش للزباين.' : 'The menu is not live for customers yet.'}
        </p>
      )}
      {placement === null && (
        <p className="muted">
          {ar
            ? 'الفرع ده لسه مالوش كود كارت ولاء. صاحب المحل بيعمله من «QR وNFC».'
            : 'This branch has no loyalty card code yet. The shop owner makes one under “QR and NFC”.'}
        </p>
      )}
    </section>
  );
}
