import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type {
  MenuBrand,
  MenuItem,
  MenuOffer,
  MerchantMenu,
} from '../../../../../packages/contracts/src/merchant-menu.js';
import { activeOffers, formatPrice, menuText, searchKey } from '../merchant-menu-format.js';
import { menuLook, menuThemeStyle } from './menu-theme.js';
import './menu-fonts.css';
import './menu-view.css';

type Category = MerchantMenu['categories'][number];
const initialOf = (text: string) => Array.from(text.trim())[0] ?? '•';

/** The nearest ancestor that scrolls (the owner's phone preview), or the page itself. */
function scrollParent(element: HTMLElement | null): HTMLElement | null {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (/(auto|scroll)/.test(overflowY) && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function OfferCarousel({
  offers,
  autoplay,
  lang,
  imageUrl,
}: {
  offers: MenuOffer[];
  autoplay: boolean;
  lang: Language;
  imageUrl: (id: string) => string;
}) {
  const ar = lang === 'ar';
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [touched, setTouched] = useState(false);
  const go = (next: number) => {
    const element = track.current;
    if (!element) return;
    element.scrollTo({
      left: next * element.clientWidth * (ar ? -1 : 1),
      behavior: reducedMotion() ? 'auto' : 'smooth',
    });
  };
  // Turn every 5 seconds until the customer touches the slides; then they're in control.
  useEffect(() => {
    if (!autoplay || touched || offers.length < 2 || reducedMotion()) return;
    const timer = setInterval(() => go((index + 1) % offers.length), 5000);
    return () => clearInterval(timer);
  }, [autoplay, touched, offers.length, index]);
  const stop = () => setTouched(true);
  return (
    <section
      className="mv-offers"
      aria-roledescription="carousel"
      aria-label={ar ? 'العروض' : 'Offers'}
    >
      <div
        ref={track}
        className="mv-offer-track"
        onScroll={(event) => {
          const element = event.currentTarget;
          setIndex(Math.round(Math.abs(element.scrollLeft) / Math.max(1, element.clientWidth)));
        }}
        onPointerDown={stop}
        onTouchStart={stop}
        onWheel={stop}
        onKeyDown={stop}
        tabIndex={offers.length > 1 ? 0 : undefined}
      >
        {offers.map((offer, at) => {
          const title = menuText(offer.title, lang);
          const subtitle = menuText(offer.subtitle, lang);
          const hasText = title || subtitle || offer.price != null;
          return (
            <figure
              key={offer.id}
              className="mv-offer"
              aria-roledescription="slide"
              aria-label={
                (ar ? `عرض ${at + 1} من ${offers.length}` : `Offer ${at + 1} of ${offers.length}`) +
                (title ? ': ' + title : '')
              }
            >
              <img src={imageUrl(offer.image)} alt={title} loading={at ? 'lazy' : 'eager'} />
              {hasText && (
                <figcaption>
                  {title && <strong dir="auto">{title}</strong>}
                  {subtitle && <span dir="auto">{subtitle}</span>}
                  {offer.price != null && (
                    <bdi className="mv-offer-price">{formatPrice(offer.price, lang)}</bdi>
                  )}
                </figcaption>
              )}
            </figure>
          );
        })}
      </div>
      {offers.length > 1 && (
        <div className="mv-dots">
          {offers.map((offer, at) => (
            <button
              key={offer.id}
              type="button"
              aria-label={ar ? `اعرض العرض ${at + 1}` : `Show offer ${at + 1}`}
              aria-current={at === index || undefined}
              onClick={() => {
                stop();
                go(at);
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function ItemPicture({
  item,
  name,
  imageUrl,
  className,
}: {
  item: MenuItem;
  name: string;
  imageUrl: (id: string) => string;
  className: string;
}) {
  return item.image ? (
    <img className={className} src={imageUrl(item.image)} alt="" loading="lazy" />
  ) : (
    // No photo: a calm tile in the shop's colors with the item's first letter, never a grey box.
    <span className={className + ' mv-no-photo'} aria-hidden="true">
      {initialOf(name)}
    </span>
  );
}

function ItemCard({
  item,
  lang,
  layout,
  imageUrl,
  open,
}: {
  item: MenuItem;
  lang: Language;
  layout: 'row' | 'card' | 'feature';
  imageUrl: (id: string) => string;
  open: (item: MenuItem) => void;
}) {
  const ar = lang === 'ar';
  const name = menuText(item.name, lang);
  const description = menuText(item.description, lang);
  const picture = layout !== 'row' || item.image;
  return (
    <li className={'mv-item mv-' + layout + (item.available ? '' : ' unavailable')}>
      <button type="button" onClick={() => open(item)}>
        {picture && (
          <ItemPicture item={item} name={name} imageUrl={imageUrl} className="mv-item-picture" />
        )}
        <span className="mv-item-copy">
          <strong dir="auto">{name}</strong>
          {description && (
            <span className="mv-item-description" dir="auto">
              {description}
            </span>
          )}
          {!item.available && (
            <small className="mv-unavailable">{ar ? 'خلص دلوقتي' : 'Sold out for now'}</small>
          )}
        </span>
        <bdi className="mv-price">{formatPrice(item.price, lang)}</bdi>
      </button>
    </li>
  );
}

/** The one menu view used by the public QR page and the owner's preview. */
export function MenuView({
  menu,
  lang,
  brand,
  imageUrl,
  logoUrl,
  actions,
  today,
}: {
  menu: MerchantMenu;
  lang: Language;
  brand: MenuBrand;
  imageUrl: (id: string) => string;
  logoUrl: string | null;
  /** Shown in the header, like the language switch. */
  actions?: ReactNode;
  today?: string;
}) {
  const ar = lang === 'ar';
  const root = useRef<HTMLElement>(null);
  const nav = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const prefix = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState('');
  const tapped = useRef(0);
  const [opened, setOpened] = useState<MenuItem>();
  const needle = searchKey(query);
  const categories: Category[] = menu.categories
    .map((category) => ({
      ...category,
      items: category.items.filter(
        (item) =>
          !needle ||
          [category.name, item.name, item.description].some((text) =>
            [text.ar, text.en].some((value) => searchKey(value).includes(needle)),
          ),
      ),
    }))
    .filter((category) => category.items.length);
  const offers = activeOffers(menu, today);
  const title = menuText(menu.title, lang) || brand.name;
  const description = menuText(menu.description, lang);
  const sectionId = (category: Category) => `${prefix}-${category.id}`;

  // The category bar marks the section being read, in the page or in the owner's preview.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const scroller = scrollParent(element);
    const update = () => {
      // Right after a tap the page is still gliding: keep the tapped category marked.
      if (Date.now() < tapped.current) return;
      const top = (nav.current?.getBoundingClientRect().bottom ?? 0) + 12;
      let current = categories[0]?.id ?? '';
      for (const category of categories) {
        const section = document.getElementById(sectionId(category));
        if (section && section.getBoundingClientRect().top <= top) current = category.id;
      }
      // The last sections may never reach the top: at the very bottom, the last one is being read.
      const page = scroller ?? document.scrollingElement;
      if (
        page &&
        page.scrollTop > 0 &&
        page.scrollTop + page.clientHeight >= page.scrollHeight - 2 &&
        categories.length
      )
        current = categories[categories.length - 1]!.id;
      setActive(current);
    };
    update();
    const target: HTMLElement | Window = scroller ?? window;
    target.addEventListener('scroll', update, { passive: true });
    return () => target.removeEventListener('scroll', update);
  }, [categories.map((category) => category.id).join()]);
  useEffect(() => {
    nav.current
      ?.querySelector('[aria-current="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);

  const open = (item: MenuItem) => {
    setOpened(item);
    dialog.current?.showModal();
  };
  const featured = menu.layout === 'editorial';
  const openedName = opened ? menuText(opened.name, lang) : '';
  return (
    <article
      ref={root}
      className={`menu-view layout-${menu.layout} hero-${menu.hero}`}
      style={menuThemeStyle(menuLook(menu, brand))}
      lang={lang}
      dir={ar ? 'rtl' : 'ltr'}
    >
      <header className="mv-head">
        {logoUrl ? (
          <img className="mv-logo" src={logoUrl} alt={brand.name} />
        ) : (
          <span className="mv-logo mv-logo-letter" aria-hidden="true">
            {initialOf(brand.name)}
          </span>
        )}
        <div className="mv-head-copy">
          <h1 dir="auto">{title}</h1>
          {title !== brand.name && (
            <p className="mv-shop" dir="auto">
              {brand.name}
            </p>
          )}
          {description && (
            <p className="mv-description" dir="auto">
              {description}
            </p>
          )}
        </div>
        {actions && <div className="mv-actions">{actions}</div>}
      </header>
      {offers.length > 0 && (
        <OfferCarousel
          offers={offers}
          autoplay={menu.autoplay !== false}
          lang={lang}
          imageUrl={imageUrl}
        />
      )}
      <label className="mv-search">
        <span className="sr-only">{ar ? 'ابحث في المنيو' : 'Search the menu'}</span>
        <input
          type="search"
          value={query}
          placeholder={ar ? 'دوّر على صنف…' : 'Search for an item…'}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {categories.length > 1 && (
        <nav
          ref={nav}
          className="mv-categories"
          aria-label={ar ? 'أقسام المنيو' : 'Menu categories'}
        >
          {categories.map((category) => (
            <a
              key={category.id}
              href={'#' + sectionId(category)}
              aria-current={active === category.id || undefined}
              onClick={(event) => {
                event.preventDefault();
                setActive(category.id);
                tapped.current = Date.now() + 900;
                document.getElementById(sectionId(category))?.scrollIntoView({
                  behavior: reducedMotion() ? 'auto' : 'smooth',
                  block: 'start',
                });
              }}
            >
              {menuText(category.name, lang)}
            </a>
          ))}
        </nav>
      )}
      <div className="mv-sections">
        {!categories.length && (
          <p className="mv-empty" role="status">
            {needle
              ? ar
                ? 'مفيش أصناف بالاسم ده.'
                : 'No matching items.'
              : ar
                ? 'لسه مفيش أصناف.'
                : 'No items yet.'}
          </p>
        )}
        {categories.map((category) => {
          const big = featured ? category.items.filter((item) => item.featured) : [];
          const rest = featured ? category.items.filter((item) => !item.featured) : category.items;
          return (
            <section key={category.id} id={sectionId(category)} className="mv-section">
              <h2 dir="auto">{menuText(category.name, lang)}</h2>
              {big.length > 0 && (
                <ul className="mv-features">
                  {big.map((item) => (
                    <ItemCard
                      key={item.id}
                      item={item}
                      lang={lang}
                      layout="feature"
                      imageUrl={imageUrl}
                      open={open}
                    />
                  ))}
                </ul>
              )}
              {rest.length > 0 && (
                <ul className={menu.layout === 'grid' ? 'mv-grid' : 'mv-list'}>
                  {rest.map((item) => (
                    <ItemCard
                      key={item.id}
                      item={item}
                      lang={lang}
                      layout={menu.layout === 'grid' ? 'card' : 'row'}
                      imageUrl={imageUrl}
                      open={open}
                    />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      <dialog
        ref={dialog}
        className="mv-dialog"
        aria-label={openedName}
        onClose={() => setOpened(undefined)}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        {opened && (
          <div className="mv-dialog-body">
            {opened.image && <img src={imageUrl(opened.image)} alt={openedName} />}
            <div className="mv-dialog-copy">
              <h3 dir="auto">{openedName}</h3>
              <bdi className="mv-price">{formatPrice(opened.price, lang)}</bdi>
              {menuText(opened.description, lang) && (
                <p dir="auto">{menuText(opened.description, lang)}</p>
              )}
              {!opened.available && (
                <small className="mv-unavailable">{ar ? 'خلص دلوقتي' : 'Sold out for now'}</small>
              )}
            </div>
            <button
              type="button"
              className="mv-close"
              aria-label={ar ? 'اقفل' : 'Close'}
              onClick={() => dialog.current?.close()}
            >
              ×
            </button>
          </div>
        )}
      </dialog>
    </article>
  );
}
