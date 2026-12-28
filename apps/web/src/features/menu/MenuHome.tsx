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
  pictured,
  Price,
  ProductImage,
  type ImageUrl,
} from './menu-bits.js';
import { OfferCarousel, OfferStories, ShopMark } from './MenuParts.js';
import { Feature } from './MenuStyles.js';
import { homeDesigns, type MenuStyle } from './menu-theme.js';

type Category = MerchantMenu['categories'][number];

/**
 * The menu's first page: the shop at the top, then the owner's sections in the owner's order
 * (offers, best sellers, the sections of the menu, the loyalty card). Empty ones never show.
 * Each template draws it its own way (homeDesigns, and "The first page" in menu-styles.css).
 */
export function MenuHome({
  menu,
  style,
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
  finding,
  suggest,
  open,
  quick,
  goCategory,
  browse,
}: {
  menu: MerchantMenu;
  style: MenuStyle;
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
  /** The search field and what it found, when the customer opened it. */
  search: ReactNode;
  /** Something is typed in the search: its results take the page. */
  finding: boolean;
  /** "Can't decide?", when the owner turned it on. */
  suggest?: ReactNode;
  open: (item: MenuItem) => void;
  quick?: (item: MenuItem) => void;
  goCategory: (id: string) => void;
  /** Into the template, on no section in particular. */
  browse: () => void;
}) {
  const ar = lang === 'ar';
  const look = menu.look ?? {};
  const design = homeDesigns[style];
  const hero = look.hero === 'image' && !heroImage ? 'tall' : (look.hero ?? 'tall');
  const categories = menu.categories.filter((category) => category.items.length);
  const logoSize = { small: 24, medium: 32, large: 44 }[look.logo ?? 'medium'];
  const pictures = look.categories ?? design.pictures;
  const cover = (category: Category) => category.items.find(pictured);
  const name = (item: MenuItem) => menuText(item.name, lang);
  const fresh = [...items.values()]
    .filter((item) => item.available && item.tags?.includes('new') && pictured(item))
    .slice(0, 8);
  const parts = homeSections(menu).filter((entry) => entry.on);

  const categoryPicture = (category: Category) => {
    const picture = pictures === 'photos' ? cover(category) : undefined;
    return picture ? (
      <ProductImage item={picture} imageUrl={imageUrl} fit={fit} className="mv-frame" />
    ) : pictures === 'text' ? null : (
      <span className="mv-category-icon" aria-hidden="true">
        <MenuIcon name={categoryIcon(category)} size={28} />
      </span>
    );
  };
  const sectionList = categories.length > 0 && (
    <ul className={`mv-sections as-${design.sections} show-${pictures}`}>
      {categories.map((category) => (
        <li key={category.id}>
          <button type="button" onClick={() => goCategory(category.id)}>
            {categoryPicture(category)}
            <span className="mv-section-copy">
              <strong dir="auto">{menuText(category.name, lang)}</strong>
              <small>{countText(category.items.length, lang)}</small>
            </span>
            <span className="mv-section-go mv-flip" aria-hidden="true">
              <MenuIcon name="arrow" size={18} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );

  /** A best seller as a picture with its name and price under it; the layout is the template's. */
  const bestCard = (item: MenuItem) => (
    <li key={item.id} className="mv-best-card">
      <button type="button" className="mv-best-open" onClick={() => open(item)}>
        <ProductImage
          item={item}
          imageUrl={imageUrl}
          fit={fit}
          large={design.best === 'spin' || design.best === 'poster'}
          label={name(item)}
          className="mv-frame"
        />
        <span className="mv-best-copy">
          <strong dir="auto">{name(item)}</strong>
          <Price item={item} lang={lang} />
        </span>
      </button>
      <AddButton item={item} lang={lang} quick={quick} />
    </li>
  );
  const bestTitle = <h2 id="mv-best">{ar ? 'الأكتر طلبًا' : 'Best sellers'}</h2>;
  const bestBody = () => {
    if (design.best === 'feature')
      return (
        <>
          <Feature
            item={best[0]!}
            lang={lang}
            imageUrl={imageUrl}
            fit={fit}
            open={open}
            quick={quick}
          />
          {best.length > 1 && (
            <>
              {bestTitle}
              <ul className="mv-best-row as-row">{best.slice(1).map(bestCard)}</ul>
            </>
          )}
        </>
      );
    if (design.best === 'lines')
      return (
        <>
          {bestTitle}
          <ul className="mv-best-lines">
            {best.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => open(item)}>
                  <strong dir="auto">{name(item)}</strong>
                  <i className="mv-leader" aria-hidden="true" />
                  <Price item={item} lang={lang} />
                </button>
              </li>
            ))}
          </ul>
        </>
      );
    if (design.best === 'deck')
      return (
        <>
          {bestTitle}
          <button type="button" className="mv-deck" onClick={browse}>
            <span className="mv-deck-cards" aria-hidden="true">
              {best.slice(0, 3).map((item) => (
                <ProductImage
                  key={item.id}
                  item={item}
                  imageUrl={imageUrl}
                  fit={fit}
                  label={name(item)}
                  className="mv-frame"
                />
              ))}
            </span>
            <span className="mv-main-button">
              {ar ? 'قلّب في الأصناف' : 'Swipe through the menu'}
            </span>
          </button>
        </>
      );
    return (
      <>
        {bestTitle}
        <ul className={'mv-best-row as-' + design.best}>{best.map(bestCard)}</ul>
      </>
    );
  };
  const sections: Record<string, ReactNode> = {
    offers:
      look.offers === 'stories'
        ? (offers.length > 0 || fresh.length > 0) && (
            <OfferStories
              offers={offers}
              fresh={fresh}
              lang={lang}
              imageUrl={imageUrl}
              items={items}
              open={open}
            />
          )
        : offers.length > 0 && (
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
      <section className="mv-home-section" aria-label={ar ? 'الأكتر طلبًا' : 'Best sellers'}>
        {bestBody()}
      </section>
    ),
    categories: sectionList && (
      <section className="mv-home-section" aria-labelledby="mv-sections">
        <h2 id="mv-sections">
          {style === 'build'
            ? ar
              ? 'تحب تبدأ بإيه؟'
              : 'What would you like?'
            : ar
              ? 'المنيو'
              : 'The menu'}
        </h2>
        {sectionList}
      </section>
    ),
    loyalty,
  };
  const shown = parts.filter((entry) => sections[entry.kind]);
  // The rail stands beside the rest of the page, not between its parts.
  const rail =
    design.sections === 'rail' && shown.some((entry) => entry.kind === 'categories') && sectionList;
  const flow = shown.filter((entry) => !(rail && entry.kind === 'categories'));
  // The colored top reaches behind the first picture in the templates led by one. Not behind a
  // product alone: with no frame of its own it would lie half on the color, half on the page.
  const reaches =
    hero === 'tall' &&
    !search &&
    ['feature', 'spin', 'deck'].includes(design.best) &&
    (flow[0]?.kind === 'offers' || (flow[0]?.kind === 'best' && !best.some((item) => item.cutout)));
  return (
    <div className="mv-home">
      <header className={'mv-hero hero-' + hero + (reaches ? ' reaches' : '')}>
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
          <ShopMark brand={brand} logoUrl={logoUrl} size={logoSize} line />
        </h1>
        {intro}
      </header>
      {search}
      {!finding && suggest}
      {!finding && (
        <div className={'mv-home-flow' + (rail ? ' with-rail' : '')}>
          {rail && (
            <nav className="mv-home-rail" aria-label={ar ? 'أقسام المنيو' : 'Menu sections'}>
              {rail}
            </nav>
          )}
          <div className="mv-home-parts">
            {flow.map((entry) => (
              <div key={entry.kind} className={'mv-home-part part-' + entry.kind}>
                {sections[entry.kind]}
              </div>
            ))}
            {/* Nothing to lead with: the way into the menu is still one tap. */}
            {!shown.some((entry) => entry.kind === 'categories') && design.best !== 'deck' && (
              <div className="mv-home-part part-browse">
                <button type="button" className="mv-main-button" onClick={browse}>
                  {ar ? 'شوف المنيو كله' : 'See the whole menu'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
