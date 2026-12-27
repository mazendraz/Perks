import type { Language } from '../../../../../packages/contracts/src/index.js';
import type {
  MenuBrand,
  MerchantMenu,
} from '../../../../../packages/contracts/src/merchant-menu.js';
import { menuStyle, menuStyles, type MenuStyle } from './menu-theme.js';
import { withSampleItems } from './menu-sample.js';
import { MenuView } from './MenuView.js';
import './menu-editor.css';

export const templateNames: Record<MenuStyle, { name: string; ar: string; en: string }> = {
  photo: { name: 'Photo Menu', ar: 'معرض صور بعمودين', en: 'A two-column photo gallery' },
  price: { name: 'Price List', ar: 'منيو مطبوع وأسعار', en: 'A printed café menu' },
  picks: { name: 'House Picks', ar: 'صنف مميز وترشيحات', en: 'One featured, picks, the rest' },
  carousel: { name: 'Carousel', ar: 'كروت بتتسحب', en: 'Cards you swipe through' },
  accordion: { name: 'Sections', ar: 'أقسام بتتفتح', en: 'Sections that open up' },
  build: { name: 'Build Your Drink', ar: 'خطوة بخطوة', en: 'Step by step' },
  stories: { name: 'Stories', ar: 'صنف في كل شاشة', en: 'One item per screen' },
  sidebar: { name: 'Sidebar', ar: 'الأقسام على الجنب', en: 'Sections at the side' },
  explore: { name: 'Explore', ar: 'صف صور لكل قسم', en: 'A photo row per section' },
  swipe: { name: 'Swipe & Pick', ar: 'كروت: احفظ أو عدّي', en: 'Cards: save or skip' },
};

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
          menu={{ ...shown, layout: style, look: { ...menu.look, start: 'browse' } }}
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
  return (
    <fieldset className="me-choices me-styles">
      <legend>{ar ? 'القالب' : 'Template'}</legend>
      {menuStyles.map((value) => (
        <label key={value} className="me-choice me-style">
          <input
            type="radio"
            name="menu-layout"
            checked={menuStyle(menu.layout) === value}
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
            <bdi>{templateNames[value].name}</bdi>
          </strong>
          <small>{templateNames[value][lang]}</small>
        </label>
      ))}
    </fieldset>
  );
}
