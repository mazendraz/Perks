import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Language } from '../../../../packages/contracts/src/index.js';
import type { MerchantMenu } from '../../../../packages/contracts/src/merchant-menu.js';
import { MenuView } from '../features/menu/MenuView.js';
import { menuStyles, type MenuStyle } from '../features/menu/menu-theme.js';
import { sampleImages, withSampleItems } from '../features/menu/menu-sample.js';
import './menu-demo.css';

/*
 * The landing page's menu demo, framed inside its phone: the real customer menu (MenuView) with the
 * editor's sample items, so a visitor can open an item, pick its choices and build an order.
 * Nothing is sent anywhere. The landing page changes the template with a postMessage.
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
      if (event.origin !== location.origin) return;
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
  const menu: MerchantMenu = withSampleItems(
    {
      title: { ar: 'قهوة ركن', en: 'Rokn Coffee' },
      description: { ar: '', en: '' },
      layout: style,
      hero: 'centered',
      categories: [],
    },
    'mixed',
  );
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
      card={{ id: 'demo', left: 2, ready: false }}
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
