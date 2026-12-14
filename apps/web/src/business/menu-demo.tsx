import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Language } from '../../../../packages/contracts/src/index.js';
import type { MerchantMenu } from '../../../../packages/contracts/src/merchant-menu.js';
import { MenuView } from './classic-menu/MenuView.js';
import { menuStyles, type MenuStyle } from './classic-menu/menu-theme.js';
import { sampleImages, withSampleItems } from './classic-menu/menu-sample.js';
import './menu-demo.css';

/*
 * The landing page's menu demo, framed inside its phone. It keeps the illustrated menu (wavy header,
 * section bands, shaped photo backgrounds) from before the Dec 12 redesign, in classic-menu/, with
 * its sample drinks; shops' own menus use features/menu. Nothing is sent anywhere: the order's
 * "sent" screen plays the cashier's answers on a timer.
 * The landing page changes the template with a postMessage.
 */

const brand = {
  name: 'قهوة ركن',
  logoAssetId: null,
  primary: '#234D40',
  accent: '#E9C46A',
  surface: '#F6F1E9',
  font: 'cairo',
} as const;

const isStyle = (value: unknown): value is MenuStyle =>
  typeof value === 'string' && (menuStyles as readonly string[]).includes(value);
const firstStyle = (): MenuStyle => {
  const asked = new URLSearchParams(location.search).get('style');
  return isStyle(asked) ? asked : 'photo';
};

function Demo() {
  const [style, setStyle] = useState(firstStyle);
  const [lang, setLang] = useState<Language>('ar');
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // A srcdoc frame's own origin reads "null": trust the landing page that framed it, no one else.
      if (event.source !== window.parent || event.origin !== window.parent.location.origin) return;
      const asked = (event.data as { menuStyle?: unknown } | null)?.menuStyle;
      if (isStyle(asked)) setStyle(asked);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);
  const menu: MerchantMenu = withSampleItems({
    title: { ar: 'قهوة ركن', en: 'Rokn Coffee' },
    description: { ar: '', en: '' },
    layout: style,
    hero: 'centered',
    categories: [],
  });
  const ar = lang === 'ar';
  return (
    <MenuView
      key={style}
      menu={menu}
      lang={lang}
      brand={brand}
      imageUrl={(id) => sampleImages[id] ?? ''}
      logoUrl={null}
      loyalty={{ slug: 'demo', reward: ar ? 'قهوة مجانية' : 'a free coffee' }}
      actions={
        <button
          type="button"
          lang={ar ? 'en' : 'ar'}
          aria-label={ar ? 'English' : 'العربية'}
          onClick={() => setLang(ar ? 'en' : 'ar')}
        >
          {ar ? 'EN' : 'ع'}
        </button>
      }
    />
  );
}

createRoot(document.getElementById('menu-demo')!).render(
  <StrictMode>
    <Demo />
  </StrictMode>,
);
