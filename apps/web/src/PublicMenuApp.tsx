import { PublicMerchantMenu } from './features/MerchantMenu.js';

/** The page behind a menu's QR, on its own: a customer never downloads the rest of the app. */
const menuCodeOf = (path: string) => /^\/menu\/([a-f0-9]{32})\/?$/.exec(path)?.[1];

export function PublicMenuApp() {
  return <PublicMerchantMenu code={menuCodeOf(location.pathname)!} />;
}
