import { useState } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type {
  MenuBrand,
  MerchantMenu,
} from '../../../../../packages/contracts/src/merchant-menu.js';
import { menuStyle, menuStyles, type MenuStyle } from './menu-theme.js';
import { withSampleItems } from './menu-sample.js';
import { MenuView } from './MenuView.js';
import './menu-editor.css';

export const templateNames: Record<
  MenuStyle,
  { name: { ar: string; en: string }; ar: string; en: string }
> = {
  sidebar: {
    name: { ar: 'أقسام على الجنب', en: 'Sidebar' },
    ar: 'لأي محل، وللمنيو الطويل',
    en: 'For any shop and long menus',
  },
  photo: {
    name: { ar: 'معرض صور', en: 'Photo Menu' },
    ar: 'لو صورك حلوة',
    en: 'When your photos are good',
  },
  price: {
    name: { ar: 'قايمة أسعار', en: 'Price List' },
    ar: 'من غير صور، زي المطبوع',
    en: 'No photos, like a printed menu',
  },
  picks: {
    name: { ar: 'اختيار البيت', en: 'House Picks' },
    ar: 'صنف مميز في الأول',
    en: 'One item leads the page',
  },
  carousel: {
    name: { ar: 'كروت بتتسحب', en: 'Carousel' },
    ar: 'صنف كبير وجنبه الباقي',
    en: 'One large item at a time',
  },
  accordion: {
    name: { ar: 'أقسام بتتفتح', en: 'Sections' },
    ar: 'كل قسم يفتح أصنافه',
    en: 'Sections that open up',
  },
  build: {
    name: { ar: 'خطوة بخطوة', en: 'Build Your Drink' },
    ar: 'قسم، صنف، اختيارات',
    en: 'Section, item, choices',
  },
  stories: {
    name: { ar: 'ستوريز', en: 'Stories' },
    ar: 'للمنيو القصير بس',
    en: 'For short menus only',
  },
  explore: {
    name: { ar: 'اكتشف', en: 'Explore' },
    ar: 'صف صور لكل قسم',
    en: 'A photo row per section',
  },
  swipe: {
    name: { ar: 'عاجبني أو اللي بعده', en: 'Swipe & Pick' },
    ar: 'كارت لكل صنف',
    en: 'A card per item',
  },
};
/** The four that suit any shop; the rest are for special cases. */
export const mainTemplates: MenuStyle[] = ['sidebar', 'photo', 'price', 'picks'];

/** The real menu in this template, shrunk to a thumbnail. */
function TemplatePreview({
  menu,
  style,
  lang,
  brand,
  imageUrl,
  logoUrl,
  hasItems,
  ordering,
}: {
  menu: MerchantMenu;
  style: MenuStyle;
  lang: Language;
  brand: MenuBrand;
  imageUrl: (id: string) => string;
  logoUrl: string | null;
  hasItems: boolean;
  /** The shop takes orders from its menu. */
  ordering: boolean;
}) {
  const shown = hasItems ? menu : withSampleItems(menu, 'mixed');
  return (
    <span className="me-template-preview" aria-hidden="true">
      <span className="me-template-screen" data-screen inert>
        <MenuView
          menu={{ ...shown, layout: style }}
          lang={lang}
          brand={brand}
          imageUrl={imageUrl}
          logoUrl={logoUrl}
          ordering={ordering}
        />
      </span>
    </span>
  );
}

/** The menu's templates, each seen as the real menu: in the menu editor and at sign-up. */
export function TemplateChoice({
  menu,
  onChange,
  lang,
  brand,
  imageUrl,
  logoUrl,
  hasItems,
  ordering,
}: {
  menu: MerchantMenu;
  onChange: (layout: MenuStyle) => void;
  lang: Language;
  brand: MenuBrand;
  imageUrl: (id: string) => string;
  logoUrl: string | null;
  /** Without items of its own, the menu borrows sample ones. */
  hasItems: boolean;
  /** The shop takes orders from its menu. */
  ordering: boolean;
}) {
  const ar = lang === 'ar';
  const current = menuStyle(menu.layout);
  const others = menuStyles.filter((value) => !mainTemplates.includes(value));
  // A shop already on one of them finds its own choice in view.
  const [more, setMore] = useState(() => others.includes(current));
  const cards = (list: readonly MenuStyle[]) =>
    list.map((value) => (
      <label key={value} className="me-choice me-style">
        <input
          type="radio"
          name="menu-layout"
          checked={current === value}
          onChange={() => onChange(value)}
        />
        <TemplatePreview
          menu={menu}
          style={value}
          lang={lang}
          brand={brand}
          imageUrl={imageUrl}
          logoUrl={logoUrl}
          hasItems={hasItems}
          ordering={ordering}
        />
        <strong>
          <bdi>{templateNames[value].name[lang]}</bdi>
        </strong>
        <small>{templateNames[value][lang]}</small>
      </label>
    ));
  return (
    <>
      <fieldset className="me-choices me-styles">
        <legend>{ar ? 'القالب' : 'Template'}</legend>
        {cards(mainTemplates)}
      </fieldset>
      <details
        className="me-more-styles"
        open={more}
        onToggle={(event) => setMore(event.currentTarget.open)}
      >
        <summary>{ar ? 'أشكال تانية' : 'Other templates'}</summary>
        {/* Each one draws the whole menu: only when they are looked at. */}
        {more && <fieldset className="me-choices me-styles">{cards(others)}</fieldset>}
      </details>
    </>
  );
}
