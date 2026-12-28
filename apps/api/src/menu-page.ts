import type { PublicMerchantMenu } from '../../../packages/contracts/src/merchant-menu.js';

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The app's page for one shop's menu, with the shop's name, a line about it and a picture in its
 * head: what WhatsApp and Facebook show under a shared link. They never run the app itself.
 */
export function menuPage(
  html: string,
  { menu, merchant }: Pick<PublicMerchantMenu, 'menu' | 'merchant'>,
  { origin, code }: { origin: string; code: string },
) {
  const title = merchant.name + ' · المنيو';
  const said = (text: { ar: string; en: string }) => text.ar.trim() || text.en.trim();
  const sections = menu.categories
    .filter((category) => category.items.length)
    .map((category) => said(category.name))
    .slice(0, 4)
    .join('، ');
  const about = said(menu.description) || (sections ? 'شوف الأصناف والأسعار: ' + sections : title);
  const url = origin + '/menu/' + code;
  const tags = [
    `<meta name="description" content="${escape(about)}" />`,
    '<meta property="og:type" content="website" />',
    `<meta property="og:title" content="${escape(title)}" />`,
    `<meta property="og:site_name" content="${escape(merchant.name)}" />`,
    `<meta property="og:description" content="${escape(about)}" />`,
    `<meta property="og:url" content="${escape(url)}" />`,
    `<meta property="og:image" content="${escape(origin + '/api/v1/public/menus/' + code + '/share.jpg')}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta name="twitter:card" content="summary_large_image" />',
  ];
  // Functions, not strings: a "$&" in a shop's name stays a "$&".
  return html
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escape(title)}</title>`)
    .replace('</head>', () => '  ' + tags.join('\n    ') + '\n  </head>');
}

/** The picture under a shared link: an offer, else the best seller, else the first photo. */
export function sharePicture({ menu }: Pick<PublicMerchantMenu, 'menu'>) {
  const items = menu.categories
    .flatMap((category) => category.items)
    .filter((item) => item.available);
  const best = items.find((item) => item.tags?.includes('best') && (item.image || item.cutout));
  const item = best ?? items.find((entry) => entry.image || entry.cutout);
  return menu.offers?.[0]?.image ?? item?.cutout ?? item?.image ?? null;
}
