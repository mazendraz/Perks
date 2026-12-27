import type { ReactNode } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type {
  ImageFit,
  MenuBrand,
  MenuItem,
  MenuOffer,
  MerchantMenu,
} from '../../../../../packages/contracts/src/merchant-menu.js';
import { homeSections, menuText } from '../merchant-menu-format.js';
import { MenuIcon } from './menu-art.js';
import {
  AddButton,
  categoryIcon,
  countText,
  Price,
  ProductImage,
  type ImageUrl,
} from './menu-bits.js';
import { OfferCarousel, ShopMark } from './MenuParts.js';

type Category = MerchantMenu['categories'][number];

/**
 * The menu's first page: the shop at the top, then the owner's sections in the owner's order
 * (offers, best sellers, the sections of the menu, the loyalty card). Empty ones never show.
 */
export function MenuHome({
  menu,
  brand,
  logoUrl,
  lang,
  imageUrl,
  fit,
  items,
  offers,
  best,
  loyalty,
  heroImage,
  intro,
  actions,
  search,
  open,
  quick,
  goCategory,
}: {
  menu: MerchantMenu;
  brand: MenuBrand;
  logoUrl: string | null;
  lang: Language;
  imageUrl: ImageUrl;
  fit: ImageFit;
  items: Map<string, MenuItem>;
  offers: MenuOffer[];
  best: MenuItem[];
  loyalty: ReactNode;
  heroImage: string | null;
  intro: ReactNode;
  actions: ReactNode;
  /** The search field, when the customer opened it. */
  search: ReactNode;
  open: (item: MenuItem) => void;
  quick?: (item: MenuItem) => void;
  goCategory: (id: string) => void;
}) {
  const ar = lang === 'ar';
  const look = menu.look ?? {};
  const hero = look.hero === 'image' && !heroImage ? 'tall' : (look.hero ?? 'tall');
  const categories = menu.categories.filter((category) => category.items.length);
  const logoSize = { small: 24, medium: 32, large: 44 }[look.logo ?? 'medium'];
  const cover = (category: Category) => category.items.find((item) => item.cutout || item.image);
  const sections: Record<string, ReactNode> = {
    offers: offers.length > 0 && (
      <OfferCarousel
        offers={offers}
        autoplay={menu.autoplay !== false}
        lang={lang}
        imageUrl={imageUrl}
        items={items}
        open={open}
        cards={look.offers === 'cards'}
      />
    ),
    best: best.length > 0 && (
      <section className="mv-home-section" aria-labelledby="mv-best">
        <h2 id="mv-best">{ar ? 'الأكتر طلبًا' : 'Best sellers'}</h2>
        <ul className="mv-best-row">
          {best.map((item) => (
            <li key={item.id} className="mv-best-card">
              <button type="button" className="mv-best-open" onClick={() => open(item)}>
                <ProductImage item={item} imageUrl={imageUrl} fit={fit} className="mv-frame" />
                <strong dir="auto">{menuText(item.name, lang)}</strong>
                <Price item={item} lang={lang} />
              </button>
              <AddButton item={item} lang={lang} quick={quick} />
            </li>
          ))}
        </ul>
      </section>
    ),
    categories: categories.length > 0 && (
      <section className="mv-home-section" aria-labelledby="mv-sections">
        <h2 id="mv-sections">{ar ? 'المنيو' : 'The menu'}</h2>
        <ul className={'mv-category-grid show-' + (look.categories ?? 'icons')}>
          {categories.map((category) => {
            const picture = cover(category);
            return (
              <li key={category.id}>
                <button type="button" onClick={() => goCategory(category.id)}>
                  {look.categories === 'photos' && picture ? (
                    <ProductImage
                      item={picture}
                      imageUrl={imageUrl}
                      fit={fit}
                      className="mv-frame"
                    />
                  ) : look.categories === 'text' ? null : (
                    <span className="mv-category-icon" aria-hidden="true">
                      <MenuIcon name={categoryIcon(category)} size={30} />
                    </span>
                  )}
                  <strong dir="auto">{menuText(category.name, lang)}</strong>
                  <small>{countText(category.items.length, lang)}</small>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    ),
    loyalty,
  };
  return (
    <div className="mv-home">
      <header className={'mv-hero hero-' + hero}>
        {hero === 'image' && heroImage && (
          <>
            <img className="mv-hero-photo" src={imageUrl(heroImage)} alt="" />
            <span className="mv-hero-scrim" />
          </>
        )}
        <div className="mv-hero-bar">
          <div className="mv-actions">{actions}</div>
        </div>
        <h1 className="mv-hero-mark">
          <ShopMark brand={brand} logoUrl={logoUrl} size={logoSize} />
        </h1>
        {intro}
        {categories.length > 1 && (
          <nav className="mv-hero-chips" aria-label={ar ? 'أقسام المنيو' : 'Menu sections'}>
            {categories.map((category) => (
              <button key={category.id} type="button" onClick={() => goCategory(category.id)}>
                <MenuIcon name={categoryIcon(category)} size={18} />
                <bdi>{menuText(category.name, lang)}</bdi>
              </button>
            ))}
          </nav>
        )}
      </header>
      {search}
      {homeSections(menu)
        .filter((entry) => entry.on && sections[entry.kind])
        .map((entry) => (
          <div key={entry.kind} className={'mv-home-part part-' + entry.kind}>
            {sections[entry.kind]}
          </div>
        ))}
    </div>
  );
}
