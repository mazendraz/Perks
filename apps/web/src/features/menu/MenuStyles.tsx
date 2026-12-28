import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type {
  ImageFit,
  MenuItem,
  MenuOffer,
  MerchantMenu,
} from '../../../../../packages/contracts/src/merchant-menu.js';
import { formatPrice, hasChoices, menuText } from '../merchant-menu-format.js';
import { tagNames } from './CustomerList.js';
import { MenuIcon } from './menu-art.js';
import {
  AddButton,
  categoryIcon,
  Chips,
  countText,
  Empty,
  Marks,
  pictured,
  Price,
  ProductImage,
  staticKind,
  type ImageUrl,
} from './menu-bits.js';
import {
  glide,
  middleChild,
  reducedMotion,
  scroller,
  showChild,
  useScreenHeight,
} from './MenuParts.js';
import type { MenuStyle } from './menu-theme.js';
import './menu-fonts.css';
import './menu-view.css';
import './menu-styles.css';

/*
 * The ten templates. Each lays the same menu out its own way; the page around them (the top bar,
 * search, the first page, the open item and the order) belongs to MenuView. Pictures always go
 * through ProductImage, so every template copes with cutouts, studio shots, photographs and items
 * without a picture.
 */

type Category = MerchantMenu['categories'][number];
export type BodyProps = {
  /** Already narrowed by the search. */
  categories: Category[];
  lang: Language;
  imageUrl: ImageUrl;
  fit: ImageFit;
  open: (item: MenuItem) => void;
  /** Straight into the order, or open first when there is something to choose. Absent on a menu
   *  that takes no orders: then no template draws an order button. */
  quick?: (item: MenuItem) => void;
  searching: boolean;
  query: string;
  setQuery: (query: string) => void;
  /** The menu's own name, when it says more than the shop name. */
  title: string;
  listCount: number;
  /** The section to show first (from the first page), and a counter to ask again. */
  focus?: { id: string; seq: number };
  /** Opens the search from the bar of section names, once the top bar has scrolled away. */
  search?: () => void;
  /** Offers to show in the browsing (when the menu has no first page). */
  offers: ReactNode;
  offerList: MenuOffer[];
  /** Best sellers in a row over the sections, in the templates that do not lead with their own. */
  bestRow: ReactNode;
  /** Sections start folded, for long menus. */
  folded: boolean;
  loyalty: ReactNode;
  best: MenuItem[];
  /** Where this phone keeps Swipe & Pick's saved items until the tab closes. */
  storeKey?: string;
};

const itemName = (item: MenuItem, lang: Language) => menuText(item.name, lang);
const ar = (lang: Language) => lang === 'ar';

/** The section being read, for a bar of section names that follows the page. */
function useSpy(
  categories: Category[],
  prefix: string,
  bar: React.RefObject<HTMLElement | null>,
  /** The names stand beside the items, not over them. */
  beside = false,
) {
  const [active, setActive] = useState(categories[0]?.id ?? '');
  const tapped = useRef(0);
  const sectionId = (id: string) => `${prefix}-${id}`;
  useEffect(() => {
    const frame = scroller(bar.current);
    const update = () => {
      if (Date.now() < tapped.current) return;
      // A preview that isn't open yet has no places to read.
      if (!bar.current?.getClientRects().length) return;
      const top = beside
        ? (frame?.getBoundingClientRect().top ?? 0) + 96
        : (bar.current?.getBoundingClientRect().bottom ?? 0) + 16;
      let current = categories[0]?.id ?? '';
      for (const category of categories) {
        const section = document.getElementById(sectionId(category.id));
        if (section && section.getBoundingClientRect().top <= top) current = category.id;
      }
      const page = frame ?? document.scrollingElement;
      if (page && page.scrollTop > 0 && page.scrollTop + page.clientHeight >= page.scrollHeight - 2)
        current = categories[categories.length - 1]?.id ?? current;
      setActive(current);
    };
    update();
    const target: HTMLElement | Window = frame ?? window;
    target.addEventListener('scroll', update, { passive: true });
    return () => target.removeEventListener('scroll', update);
  }, [categories.map((category) => category.id).join()]);
  useEffect(() => {
    // Only the bar scrolls sideways to its current section, never the page.
    const element = bar.current;
    const current = element?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!element || !current) return;
    const box = element.getBoundingClientRect();
    const place = current.getBoundingClientRect();
    if (beside) {
      element.scrollBy({ top: place.top + place.height / 2 - (box.top + box.height / 2) });
      return;
    }
    if (element.scrollWidth <= element.clientWidth) return;
    element.scrollBy({ left: place.left + place.width / 2 - (box.left + box.width / 2) });
  }, [active]);
  const jump = (id: string, smooth = true) => {
    setActive(id);
    tapped.current = Date.now() + 900;
    document
      .getElementById(sectionId(id))
      ?.scrollIntoView({ behavior: smooth ? glide() : 'auto', block: 'start' });
  };
  return { active, jump, sectionId };
}

const BarSearch = ({ lang, search }: { lang: Language; search: () => void }) => (
  <button
    type="button"
    className="mv-bar-search"
    aria-label={ar(lang) ? 'ابحث في المنيو' : 'Search the menu'}
    onClick={search}
  >
    <MenuIcon name="search" size={20} />
  </button>
);

/** The bar of section names that stays at the top while the sections scroll under it. */
function SectionNav({
  categories,
  lang,
  spy,
  bar,
  search,
  className = '',
}: {
  categories: Category[];
  lang: Language;
  spy: ReturnType<typeof useSpy>;
  bar: React.RefObject<HTMLElement | null>;
  search?: () => void;
  className?: string;
}) {
  if (categories.length < 2) return null;
  return (
    <nav
      ref={bar}
      className={'mv-categories ' + className}
      aria-label={ar(lang) ? 'أقسام المنيو' : 'Menu sections'}
    >
      {categories.map((category) => (
        <a
          key={category.id}
          href={'#' + spy.sectionId(category.id)}
          aria-current={spy.active === category.id || undefined}
          onClick={(event) => {
            event.preventDefault();
            spy.jump(category.id);
          }}
        >
          <bdi>{menuText(category.name, lang)}</bdi>
        </a>
      ))}
      {search && <BarSearch lang={lang} search={search} />}
    </nav>
  );
}
/** Opening a section from the first page lands on it. */
function useFocus(focus: BodyProps['focus'], go: (id: string) => void) {
  useEffect(() => {
    if (focus) requestAnimationFrame(() => go(focus.id));
  }, [focus?.seq]);
}

/** Long menus: every section folded under its name but the first. Jumping to one opens it. */
function useFolds(categories: Category[], folded: boolean, spy: ReturnType<typeof useSpy>) {
  const [opened, setOpened] = useState<string[]>([]);
  const isOpen = (id: string) => !folded || id === categories[0]?.id || opened.includes(id);
  const jump = (id: string, smooth = true) => {
    if (!isOpen(id)) setOpened((list) => [...list, id]);
    requestAnimationFrame(() => spy.jump(id, smooth));
  };
  const toggle = (id: string) =>
    setOpened((list) => (list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id]));
  return { folded, isOpen, toggle, spy: { ...spy, jump } };
}
/** A section's name; in a folded menu it opens and closes its items. */
function SectionName({
  category,
  lang,
  folds,
  count,
  className,
}: {
  category: Category;
  lang: Language;
  folds: ReturnType<typeof useFolds>;
  count?: boolean;
  className?: string;
}) {
  const name = (
    <>
      <bdi>{menuText(category.name, lang)}</bdi>
      {(count || folds.folded) && <small>{countText(category.items.length, lang)}</small>}
    </>
  );
  const open = folds.isOpen(category.id);
  return (
    <h2 className={className}>
      {folds.folded ? (
        <button
          type="button"
          className="mv-fold-name-button"
          aria-expanded={open}
          onClick={() => folds.toggle(category.id)}
        >
          {name}
          <MenuIcon name="chevron" size={20} />
        </button>
      ) : (
        name
      )}
    </h2>
  );
}
const Note = ({ item, lang }: { item: MenuItem; lang: Language }) => {
  const text = menuText(item.description, lang);
  return text ? (
    <small className="mv-row-note" dir="auto">
      {text}
    </small>
  ) : null;
};

/* ---- 01 Photo Menu: a two-column gallery in even frames ---- */
function PhotoBody({
  categories,
  lang,
  imageUrl,
  fit,
  open,
  quick,
  searching,
  focus,
  offers,
  search,
  loyalty,
  bestRow,
  folded,
}: BodyProps) {
  const prefix = useId().replace(/\W/g, '');
  const bar = useRef<HTMLElement>(null);
  const folds = useFolds(categories, folded && !searching, useSpy(categories, prefix, bar));
  const { spy } = folds;
  useFocus(focus, (id) => spy.jump(id, false));
  return (
    <div className="mv-gallery-page">
      {offers}
      {bestRow}
      <SectionNav categories={categories} lang={lang} spy={spy} bar={bar} search={search} />
      {!categories.length && <Empty lang={lang} searching={searching} />}
      {categories.map((category, index) => (
        <Fragment key={category.id}>
          <section id={spy.sectionId(category.id)} className="mv-section">
            <SectionName category={category} lang={lang} folds={folds} count />
            <ul className="mv-gallery" hidden={!folds.isOpen(category.id)}>
              {category.items.map((item) => (
                <li key={item.id} className={'mv-tile' + (item.available ? '' : ' unavailable')}>
                  <button type="button" className="mv-tile-open" onClick={() => open(item)}>
                    <ProductImage
                      item={item}
                      imageUrl={imageUrl}
                      fit={fit}
                      icon={categoryIcon(category)}
                      label={itemName(item, lang)}
                      className="mv-frame"
                    />
                    <span className="mv-tile-copy">
                      <strong dir="auto">{itemName(item, lang)}</strong>
                      <Note item={item} lang={lang} />
                      <Price item={item} lang={lang} />
                      <Marks item={item} lang={lang} />
                    </span>
                  </button>
                  <AddButton item={item} lang={lang} quick={quick} className="mv-plus on-frame" />
                </li>
              ))}
            </ul>
          </section>
          {index === 0 && loyalty}
        </Fragment>
      ))}
    </div>
  );
}

/* ---- 02 Price List: a printed café menu, words only; a line opens on its picture and details ---- */
function PriceBody({
  categories,
  lang,
  imageUrl,
  fit,
  open,
  quick,
  searching,
  focus,
  offers,
  search,
  loyalty,
  folded,
}: BodyProps) {
  const prefix = useId().replace(/\W/g, '');
  const bar = useRef<HTMLElement>(null);
  const folds = useFolds(categories, folded && !searching, useSpy(categories, prefix, bar));
  const { spy } = folds;
  const [opened, setOpened] = useState('');
  useFocus(focus, (id) => spy.jump(id, false));
  return (
    <div className="mv-print">
      {offers}
      <SectionNav
        categories={categories}
        lang={lang}
        spy={spy}
        bar={bar}
        search={search}
        className="text"
      />
      {!categories.length && <Empty lang={lang} searching={searching} />}
      {categories.map((category) => (
        <section key={category.id} id={spy.sectionId(category.id)} className="mv-section">
          <SectionName category={category} lang={lang} folds={folds} className="mv-divider" />
          <ul className="mv-print-list" hidden={!folds.isOpen(category.id)}>
            {category.items.map((item) => {
              const isOpen = opened === item.id;
              const description = menuText(item.description, lang);
              const panel = `${prefix}-d-${item.id}`;
              return (
                <li
                  key={item.id}
                  className={
                    'mv-print-item' +
                    (item.available ? '' : ' unavailable') +
                    (isOpen ? ' open' : '')
                  }
                >
                  <button
                    type="button"
                    className="mv-print-line"
                    aria-expanded={isOpen}
                    aria-controls={panel}
                    onClick={() => setOpened(isOpen ? '' : item.id)}
                  >
                    <strong dir="auto">{itemName(item, lang)}</strong>
                    <i className="mv-leader" aria-hidden="true" />
                    <Price item={item} lang={lang} />
                    <MenuIcon name="chevron" size={18} />
                  </button>
                  {description && !isOpen && (
                    <p className="mv-print-note" dir="auto">
                      {description}
                    </p>
                  )}
                  <Marks item={item} lang={lang} />
                  <div id={panel} className="mv-print-more" inert={!isOpen}>
                    <div>
                      {pictured(item) && (
                        <ProductImage
                          item={item}
                          imageUrl={imageUrl}
                          fit={fit}
                          className="mv-frame wide"
                        />
                      )}
                      {description && <p dir="auto">{description}</p>}
                      {item.sizes?.length ? (
                        <p className="mv-print-sizes">
                          {item.sizes.map((size, at) => (
                            <span key={at}>
                              <bdi>{menuText(size.name, lang)}</bdi>{' '}
                              <bdi>{formatPrice(size.price, lang)}</bdi>
                            </span>
                          ))}
                        </p>
                      ) : null}
                      {quick && item.available && (
                        <button
                          type="button"
                          className="mv-outline-button"
                          onClick={() => (hasChoices(item) ? open(item) : quick(item))}
                        >
                          {hasChoices(item)
                            ? ar(lang)
                              ? 'اختار وضيف'
                              : 'Choose and add'
                            : ar(lang)
                              ? 'ضيف للطلب'
                              : 'Add to order'}
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {loyalty}
    </div>
  );
}

/* ---- 03 House Picks: one item featured, picks beside it, the rest in a list ---- */
export function Feature({
  item,
  lang,
  imageUrl,
  fit,
  open,
  quick,
}: {
  item: MenuItem;
  lang: Language;
  imageUrl: ImageUrl;
  fit: ImageFit;
  open: (item: MenuItem) => void;
  quick?: (item: MenuItem) => void;
}) {
  const kind = staticKind(item);
  const description = menuText(item.description, lang);
  return (
    <section
      className={'mv-feature kind-' + kind}
      aria-label={ar(lang) ? 'اختيار البيت' : 'House pick'}
    >
      {kind !== 'none' && (
        <ProductImage
          item={item}
          imageUrl={imageUrl}
          fit={fit}
          large
          className="mv-frame mv-feature-photo"
        />
      )}
      <div className="mv-feature-copy">
        <small className="mv-kicker">{ar(lang) ? 'اختيار البيت' : 'House pick'}</small>
        <h2 dir="auto">{itemName(item, lang)}</h2>
        {description && <p dir="auto">{description}</p>}
        <div className="mv-feature-row">
          <Price item={item} lang={lang} />
          {quick && item.available && (
            <button
              type="button"
              className="mv-main-button compact"
              onClick={() => (hasChoices(item) ? open(item) : quick(item))}
            >
              <span>
                {hasChoices(item)
                  ? ar(lang)
                    ? 'اختار وضيف'
                    : 'Choose'
                  : ar(lang)
                    ? 'ضيف للطلب'
                    : 'Add'}
              </span>
              <MenuIcon name="plus" size={18} />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
function PicksBody({
  categories,
  lang,
  imageUrl,
  fit,
  open,
  quick,
  searching,
  focus,
  offers,
  search,
  loyalty,
  best,
  folded,
}: BodyProps) {
  const prefix = useId().replace(/\W/g, '');
  const bar = useRef<HTMLElement>(null);
  const all = categories.flatMap((category) => category.items);
  const ready = all.filter((item) => item.available);
  const cover = searching
    ? undefined
    : (ready.find((item) => item.featured && pictured(item)) ??
      ready.find((item) => item.featured) ??
      best[0] ??
      ready.find(pictured) ??
      ready[0]);
  const picks = (best.length ? best : ready.filter(pictured))
    .filter((item) => item !== cover)
    .slice(0, 8);
  const rest = categories
    .map((category) => ({
      ...category,
      items: category.items.filter((item) => item !== cover || category.items.length === 1),
    }))
    .filter((category) => category.items.length);
  const folds = useFolds(rest, folded && !searching, useSpy(rest, prefix, bar));
  const { spy } = folds;
  useFocus(focus, (id) => spy.jump(id, false));
  return (
    <div className="mv-picks">
      {cover && (
        <Feature item={cover} lang={lang} imageUrl={imageUrl} fit={fit} open={open} quick={quick} />
      )}
      {offers}
      {!searching && picks.length > 1 && (
        <section className="mv-home-section">
          <h2>{ar(lang) ? 'نرشّحلك' : 'We recommend'}</h2>
          <ul className="mv-best-row">
            {picks.map((item) => (
              <li key={item.id} className="mv-best-card">
                <button type="button" className="mv-best-open" onClick={() => open(item)}>
                  <ProductImage item={item} imageUrl={imageUrl} fit={fit} className="mv-frame" />
                  <span className="mv-best-copy">
                    <strong dir="auto">{itemName(item, lang)}</strong>
                    <Price item={item} lang={lang} />
                  </span>
                </button>
                <AddButton item={item} lang={lang} quick={quick} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {loyalty}
      <SectionNav categories={rest} lang={lang} spy={spy} bar={bar} search={search} />
      {!rest.length && <Empty lang={lang} searching={searching} />}
      {rest.map((category) => (
        <section key={category.id} id={spy.sectionId(category.id)} className="mv-section">
          <SectionName category={category} lang={lang} folds={folds} />
          <ul className="mv-rows" hidden={!folds.isOpen(category.id)}>
            {category.items.map((item) => (
              <Row
                key={item.id}
                item={item}
                lang={lang}
                imageUrl={imageUrl}
                fit={fit}
                open={open}
                quick={quick}
                icon={categoryIcon(category)}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** One product as a list row: picture, name, price, add. Text alone when there is no picture. */
function Row({
  item,
  lang,
  imageUrl,
  fit,
  open,
  quick,
  icon,
}: {
  item: MenuItem;
  lang: Language;
  imageUrl: ImageUrl;
  fit: ImageFit;
  open: (item: MenuItem) => void;
  quick?: (item: MenuItem) => void;
  icon: ReturnType<typeof categoryIcon>;
}) {
  const description = menuText(item.description, lang);
  return (
    <li
      className={
        'mv-row' + (item.available ? '' : ' unavailable') + (pictured(item) ? '' : ' text-only')
      }
    >
      <button type="button" className="mv-row-open" onClick={() => open(item)}>
        {pictured(item) && (
          <ProductImage
            item={item}
            imageUrl={imageUrl}
            fit={fit}
            icon={icon}
            className="mv-frame thumb"
          />
        )}
        <span className="mv-row-copy">
          <strong dir="auto">{itemName(item, lang)}</strong>
          {description && (
            <small className="mv-row-note" dir="auto">
              {description}
            </small>
          )}
          <span className="mv-row-meta">
            <Price item={item} lang={lang} />
            <Marks item={item} lang={lang} />
          </span>
        </span>
      </button>
      <AddButton item={item} lang={lang} quick={quick} />
    </li>
  );
}

/* ---- 04 Carousel: cards that snap, the neighbours peeking, details of the one in front ---- */
function CarouselBody({
  categories,
  lang,
  imageUrl,
  fit,
  open,
  quick,
  searching,
  focus,
  offers,
  loyalty,
}: BodyProps) {
  const [picked, setPicked] = useState(focus?.id ?? '');
  const category = categories.find((entry) => entry.id === picked) ?? categories[0];
  const track = useRef<HTMLDivElement>(null);
  const thumbs = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const row = thumbs.current;
    const place = row?.children[index]?.getBoundingClientRect();
    if (!row || !place) return;
    const box = row.getBoundingClientRect();
    row.scrollBy({ left: place.left + place.width / 2 - (box.left + box.width / 2) });
  }, [index]);
  const items = category?.items ?? [];
  const item = items[Math.min(index, items.length - 1)];
  useEffect(() => {
    if (focus) setPicked(focus.id);
  }, [focus?.seq]);
  useEffect(() => {
    setIndex(0);
    if (track.current) track.current.scrollLeft = 0;
  }, [category?.id]);
  if (!category || !item) return <Empty lang={lang} searching={searching} />;
  const description = menuText(item.description, lang);
  return (
    <div className="mv-carousel">
      {offers}
      {categories.length > 1 && (
        <Chips
          label={ar(lang) ? 'أقسام المنيو' : 'Menu sections'}
          options={categories.map((entry) => ({ id: entry.id, name: menuText(entry.name, lang) }))}
          current={category.id}
          pick={setPicked}
          className="sticky"
        />
      )}
      <div
        ref={track}
        className="mv-spin"
        onScroll={() => setIndex(middleChild(track.current))}
        aria-label={menuText(category.name, lang)}
      >
        {items.map((entry, at) => (
          <button
            key={entry.id}
            type="button"
            className={
              'mv-spin-card' + (at === index ? ' on' : '') + (entry.available ? '' : ' unavailable')
            }
            aria-label={itemName(entry, lang)}
            aria-current={at === index || undefined}
            onClick={() => (at === index ? open(entry) : showChild(track.current, at, 'center'))}
          >
            <ProductImage
              item={entry}
              imageUrl={imageUrl}
              fit={fit}
              icon={categoryIcon(category)}
              className="mv-frame"
            />
            {!pictured(entry) && (
              <strong className="mv-spin-name" dir="auto">
                {itemName(entry, lang)}
              </strong>
            )}
          </button>
        ))}
      </div>
      {items.length > 1 && (
        <div className="mv-thumbs" ref={thumbs}>
          {items.map((entry, at) => (
            <button
              key={entry.id}
              type="button"
              aria-label={(ar(lang) ? 'اعرض ' : 'Show ') + itemName(entry, lang)}
              aria-current={at === index || undefined}
              onClick={() => showChild(track.current, at, 'center')}
            >
              <ProductImage
                item={entry}
                imageUrl={imageUrl}
                fit={fit}
                icon={categoryIcon(category)}
                className="mv-frame round"
              />
            </button>
          ))}
        </div>
      )}
      <div className={'mv-spin-copy' + (item.available ? '' : ' unavailable')} aria-live="polite">
        <h2 dir="auto">{itemName(item, lang)}</h2>
        <Price item={item} lang={lang} />
        <Marks item={item} lang={lang} />
        {description && <p dir="auto">{description}</p>}
        {quick && item.available && (
          <button type="button" className="mv-main-button" onClick={() => quick(item)}>
            <span>
              {hasChoices(item)
                ? ar(lang)
                  ? 'اختار وضيف'
                  : 'Choose and add'
                : ar(lang)
                  ? 'ضيف للطلب'
                  : 'Add to order'}
            </span>
            <MenuIcon name="plus" size={20} />
          </button>
        )}
      </div>
      {items.length > 2 && (
        <section className="mv-section">
          <h2>
            <bdi>{menuText(category.name, lang)}</bdi>
            <small>{countText(items.length, lang)}</small>
          </h2>
          <ul className="mv-rows">
            {items.map((entry) => (
              <Row
                key={entry.id}
                item={entry}
                lang={lang}
                imageUrl={imageUrl}
                fit={fit}
                open={open}
                quick={quick}
                icon={categoryIcon(category)}
              />
            ))}
          </ul>
        </section>
      )}
      {loyalty}
    </div>
  );
}

/* ---- 05 Sections: each section opens on its items ---- */
function AccordionBody({
  categories,
  lang,
  imageUrl,
  fit,
  open,
  quick,
  searching,
  title,
  focus,
  offers,
  loyalty,
}: BodyProps) {
  const prefix = useId();
  const [opened, setOpened] = useState<string[]>(() =>
    focus ? [focus.id] : categories.slice(0, 1).map((c) => c.id),
  );
  const refs = useRef<Record<string, HTMLElement | null>>({});
  useFocus(focus, (id) => {
    setOpened((list) => (list.includes(id) ? list : [...list, id]));
    refs.current[id]?.scrollIntoView({ block: 'start' });
  });
  return (
    <div className="mv-folds">
      {title && (
        <h2 className="mv-big-title">
          <bdi>{title}</bdi>
        </h2>
      )}
      {offers}
      {!categories.length && <Empty lang={lang} searching={searching} />}
      {categories.map((category) => {
        const isOpen = searching || opened.includes(category.id);
        const cover = category.items.find(pictured);
        const panel = `${prefix}-${category.id}`;
        return (
          <section
            key={category.id}
            ref={(node) => {
              refs.current[category.id] = node;
            }}
            className={'mv-fold' + (isOpen ? ' open' : '')}
          >
            <h3>
              <button
                type="button"
                className="mv-fold-head"
                aria-expanded={isOpen}
                aria-controls={panel}
                onClick={() =>
                  setOpened(
                    opened.includes(category.id)
                      ? opened.filter((id) => id !== category.id)
                      : [...opened, category.id],
                  )
                }
              >
                {cover ? (
                  <ProductImage
                    item={cover}
                    imageUrl={imageUrl}
                    fit={fit}
                    className="mv-frame thumb"
                  />
                ) : (
                  <span className="mv-fold-icon" aria-hidden="true">
                    <MenuIcon name={categoryIcon(category)} size={26} />
                  </span>
                )}
                <span className="mv-fold-name">
                  <strong dir="auto">{menuText(category.name, lang)}</strong>
                  <small>
                    {isOpen
                      ? countText(category.items.length, lang)
                      : category.items
                          .slice(0, 3)
                          .map((item) => itemName(item, lang))
                          .join(ar(lang) ? '، ' : ', ') + (category.items.length > 3 ? '…' : '')}
                  </small>
                </span>
                <span className="mv-fold-chevron" aria-hidden="true">
                  <MenuIcon name="chevron" size={22} />
                </span>
              </button>
            </h3>
            <div id={panel} className="mv-fold-body" inert={!isOpen}>
              <div>
                <ul className="mv-rows">
                  {category.items.map((item) => (
                    <Row
                      key={item.id}
                      item={item}
                      lang={lang}
                      imageUrl={imageUrl}
                      fit={fit}
                      open={open}
                      quick={quick}
                      icon={categoryIcon(category)}
                    />
                  ))}
                </ul>
              </div>
            </div>
          </section>
        );
      })}
      {loyalty}
    </div>
  );
}

/* ---- 06 Build Your Drink: section, then item, then its choices one by one ---- */
function BuildBody({
  categories,
  lang,
  imageUrl,
  fit,
  open,
  quick,
  searching,
  title,
  focus,
  offers,
  loyalty,
  bestRow,
}: BodyProps) {
  const [chosen, setChosen] = useState(focus?.id ?? '');
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) setChosen(focus.id);
  }, [focus?.seq]);
  const category = categories.find((entry) => entry.id === chosen);
  const choose = (id: string) => {
    setChosen(id);
    top.current?.scrollIntoView({ block: 'start' });
  };
  // One section only: straight to its items.
  const single = categories.length === 1 ? categories[0] : undefined;
  const shown = searching ? categories : category ? [category] : single ? [single] : [];
  const step = searching || category || single ? 2 : 1;
  return (
    <div className="mv-builder" ref={top}>
      <div className="mv-build-intro">
        <h2 className="mv-big-title">
          <bdi>
            {title ||
              (quick
                ? ar(lang)
                  ? 'ركّب طلبك'
                  : 'Build your order'
                : ar(lang)
                  ? 'المنيو'
                  : 'Menu')}
          </bdi>
        </h2>
        {/* The steps lead to an order: a menu that takes none is just sections and items. */}
        {quick && (
          <ol className="mv-steps small" aria-label={ar(lang) ? 'الخطوات' : 'Steps'}>
            {[
              ar(lang) ? 'القسم' : 'Section',
              ar(lang) ? 'الصنف' : 'Item',
              ar(lang) ? 'اختياراتك' : 'Your choices',
            ].map((label, at) => (
              <li
                key={label}
                className={at + 1 < step ? 'done' : at + 1 === step ? 'now' : undefined}
                aria-current={at + 1 === step ? 'step' : undefined}
              >
                <span>{at + 1 < step ? <MenuIcon name="check" size={14} /> : at + 1}</span>
                <small>{label}</small>
              </li>
            ))}
          </ol>
        )}
      </div>
      {step === 1 && offers}
      {!categories.length && <Empty lang={lang} searching={searching} />}
      {step === 1 ? (
        <>
          <ul className="mv-category-grid">
            {categories.map((entry) => {
              const cover = entry.items.find(pictured);
              return (
                <li key={entry.id}>
                  <button type="button" onClick={() => choose(entry.id)}>
                    {cover ? (
                      <ProductImage
                        item={cover}
                        imageUrl={imageUrl}
                        fit={fit}
                        className="mv-frame mv-category-photo"
                      />
                    ) : (
                      <span className="mv-category-icon" aria-hidden="true">
                        <MenuIcon name={categoryIcon(entry)} size={30} />
                      </span>
                    )}
                    <strong dir="auto">{menuText(entry.name, lang)}</strong>
                    <small>{countText(entry.items.length, lang)}</small>
                  </button>
                </li>
              );
            })}
          </ul>
          {bestRow}
        </>
      ) : (
        <>
          {!searching && !single && (
            <button type="button" className="mv-back-link" onClick={() => setChosen('')}>
              <span className="mv-flip">
                <MenuIcon name="back" size={18} />
              </span>
              {ar(lang) ? 'كل الأقسام' : 'All sections'}
            </button>
          )}
          {shown.map((entry) => (
            <section key={entry.id} className="mv-section">
              <h3 dir="auto">{menuText(entry.name, lang)}</h3>
              <ul className="mv-gallery">
                {entry.items.map((item) => (
                  <li key={item.id} className={'mv-tile' + (item.available ? '' : ' unavailable')}>
                    <button type="button" className="mv-tile-open" onClick={() => open(item)}>
                      <ProductImage
                        item={item}
                        imageUrl={imageUrl}
                        fit={fit}
                        icon={categoryIcon(entry)}
                        label={itemName(item, lang)}
                        className="mv-frame"
                      />
                      <span className="mv-tile-copy">
                        <strong dir="auto">{itemName(item, lang)}</strong>
                        <Price item={item} lang={lang} />
                        <span className="mv-tile-go">
                          {!item.available
                            ? ar(lang)
                              ? 'خلص دلوقتي'
                              : 'Sold out'
                            : hasChoices(item)
                              ? ar(lang)
                                ? 'ظبّطه'
                                : 'Customize'
                              : ar(lang)
                                ? 'اطلبه'
                                : 'Choose'}
                          <span className="mv-flip">
                            <MenuIcon name="arrow" size={14} />
                          </span>
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
      {loyalty}
    </div>
  );
}

/* ---- 07 Stories: one item per screen, turned by the customer, sections always at hand ---- */
type Slide = { key: string; group: number; item?: MenuItem; offer?: MenuOffer };
function StoriesBody({
  categories,
  offerList,
  lang,
  imageUrl,
  fit,
  open,
  quick,
  searching,
  listCount,
  focus,
  loyalty,
}: BodyProps) {
  const root = useRef<HTMLDivElement>(null);
  const index = useRef<HTMLDialogElement>(null);
  const chips = useRef<HTMLDivElement>(null);
  const height = useScreenHeight(root);
  const slides: Slide[] = [
    ...(searching ? [] : offerList.map((offer) => ({ key: offer.id, group: -1, offer }))),
    ...categories.flatMap((category, group) =>
      category.items.map((item) => ({ key: item.id, group, item })),
    ),
  ];
  const signature = slides.map((slide) => slide.key).join();
  const [at, setAt] = useState(0);
  const press = useRef<{ x: number; y: number; time: number } | null>(null);
  const pressedAt = useRef(0);
  const swiped = useRef(false);
  useEffect(() => setAt(0), [signature]);
  useEffect(() => {
    if (!focus) return;
    const first = slides.findIndex(
      (slide) => slide.group >= 0 && categories[slide.group]?.id === focus.id,
    );
    if (first >= 0) setAt(first);
  }, [focus?.seq]);
  const slide = slides[Math.min(at, slides.length - 1)];
  useEffect(() => {
    const row = chips.current?.querySelector<HTMLElement>('.mv-chips');
    const current = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && current) {
      const box = row.getBoundingClientRect();
      const place = current.getBoundingClientRect();
      row.scrollBy({ left: place.left + place.width / 2 - (box.left + box.width / 2) });
    }
  }, [slide?.group]);
  if (!slide) return <Empty lang={lang} searching={searching} />;
  const current = slides.indexOf(slide);
  const group = slides.filter((entry) => entry.group === slide.group);
  const place = group.indexOf(slide);
  const go = (to: number) => setAt(Math.max(0, Math.min(slides.length - 1, to)));
  // A swipe or a long press is not also a tap; a key press always is.
  const tap = (event: { detail: number }, to: number) => {
    if (event.detail > 0 && (swiped.current || Date.now() - pressedAt.current > 450)) return;
    go(to);
  };
  const rtl = ar(lang);
  const { item, offer } = slide;
  const name = item ? itemName(item, lang) : offer ? menuText(offer.title, lang) : '';
  const kind = offer ? 'photo' : item ? staticKind(item) : 'none';
  const marks = item
    ? item.available
      ? (item.tags ?? []).map((tag) => tagNames[tag][lang])
      : [rtl ? 'خلص دلوقتي' : 'Sold out']
    : [];
  const sections = [
    ...(offerList.length && !searching ? [{ id: 'offers', name: rtl ? 'العروض' : 'Offers' }] : []),
    ...categories.map((category) => ({ id: category.id, name: menuText(category.name, lang) })),
  ];
  const sectionOf = slide.group < 0 ? 'offers' : categories[slide.group]!.id;
  return (
    <div
      ref={root}
      className={'mv-story kind-' + kind + (listCount ? ' with-list' : '')}
      style={height ? { height: Math.max(560, height - 80) } : undefined}
      onPointerDown={(event) => {
        press.current = { x: event.clientX, y: event.clientY, time: Date.now() };
        pressedAt.current = Date.now();
        swiped.current = false;
      }}
      onPointerUp={(event) => {
        const start = press.current;
        press.current = null;
        if (!start) return;
        const dx = event.clientX - start.x;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(event.clientY - start.y)) {
          swiped.current = true;
          // The next story comes from the side the page reads towards.
          go(current + (dx < 0 !== rtl ? 1 : -1));
        }
      }}
      onPointerCancel={() => {
        press.current = null;
      }}
    >
      <div className="mv-story-bars" aria-hidden="true">
        {group.map((entry, n) => (
          <i key={entry.key} className={n <= place ? 'full' : undefined} />
        ))}
      </div>
      {sections.length > 1 && (
        <div ref={chips}>
          <Chips
            label={rtl ? 'أقسام المنيو' : 'Menu sections'}
            options={sections}
            current={sectionOf}
            pick={(id) =>
              go(
                slides.findIndex((entry) =>
                  id === 'offers'
                    ? entry.group < 0
                    : entry.group >= 0 && categories[entry.group]!.id === id,
                ),
              )
            }
            className="mv-story-chips"
          />
        </div>
      )}
      <div className="mv-story-stage" key={slide.key}>
        {offer ? (
          <span className="mv-frame mv-story-photo offer">
            <img src={imageUrl(offer.image)} alt="" loading="lazy" decoding="async" />
          </span>
        ) : item && pictured(item) ? (
          <ProductImage
            item={item}
            imageUrl={imageUrl}
            fit={fit}
            large
            className={'mv-frame ' + (item.cutout ? 'mv-story-product' : 'mv-story-photo')}
          />
        ) : (
          <span className="mv-story-type" aria-hidden="true">
            <MenuIcon
              name={categories[slide.group] ? categoryIcon(categories[slide.group]!) : 'star'}
              size={44}
            />
          </span>
        )}
      </div>
      <button
        type="button"
        className="mv-story-prev"
        aria-label={rtl ? 'اللي قبله' : 'Previous'}
        disabled={current === 0}
        onClick={(event) => tap(event, current - 1)}
      />
      <button
        type="button"
        className="mv-story-next"
        aria-label={rtl ? 'اللي بعده' : 'Next'}
        disabled={current === slides.length - 1}
        onClick={(event) => tap(event, current + 1)}
      />
      <div className="mv-story-copy" aria-live="polite">
        <p className="mv-story-place">
          <bdi>{sections.find((entry) => entry.id === sectionOf)?.name}</bdi> · {place + 1}/
          {group.length}
        </p>
        {item ? (
          <button type="button" className="mv-story-name" onClick={() => open(item)}>
            <strong dir="auto">{name}</strong>
            <Note item={item} lang={lang} />
            <Price item={item} lang={lang} />
          </button>
        ) : (
          offer && (
            <div className="mv-story-name">
              {name && <strong dir="auto">{name}</strong>}
              {menuText(offer.subtitle, lang) && (
                <span dir="auto">{menuText(offer.subtitle, lang)}</span>
              )}
              {offer.price != null && (
                <span className="mv-price">
                  <bdi>{formatPrice(offer.price, lang)}</bdi>
                </span>
              )}
            </div>
          )
        )}
        {marks.length > 0 && (
          <ul className="mv-story-tags">
            {marks.map((mark) => (
              <li key={mark}>{mark}</li>
            ))}
          </ul>
        )}
        <div className="mv-story-actions">
          {quick && item?.available && (
            <button type="button" className="mv-story-add" onClick={() => quick(item)}>
              <span>
                {hasChoices(item)
                  ? rtl
                    ? 'اختار وضيف'
                    : 'Choose and add'
                  : rtl
                    ? 'ضيف للطلب'
                    : 'Add to order'}
              </span>
              <MenuIcon name="plus" size={20} />
            </button>
          )}
          <button
            type="button"
            className="mv-story-all"
            aria-label={rtl ? 'كل الأصناف' : 'All items'}
            onClick={() => index.current?.showModal()}
          >
            <MenuIcon name="grid" size={22} />
          </button>
        </div>
      </div>
      <dialog
        ref={index}
        className="mv-dialog mv-story-index"
        aria-label={rtl ? 'كل الأصناف' : 'All items'}
        onClick={(event) => {
          if (event.target === event.currentTarget) index.current?.close();
        }}
      >
        <div className="mv-dialog-body">
          <h3>{rtl ? 'كل الأصناف' : 'All items'}</h3>
          {categories.map((category, groupAt) => (
            <section key={category.id}>
              <h4 dir="auto">{menuText(category.name, lang)}</h4>
              <ul>
                {category.items.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      aria-current={entry === item || undefined}
                      onClick={() => {
                        go(slides.findIndex((s) => s.group === groupAt && s.item === entry));
                        index.current?.close();
                      }}
                    >
                      <ProductImage
                        item={entry}
                        imageUrl={imageUrl}
                        fit={fit}
                        icon={categoryIcon(category)}
                        className="mv-frame round"
                      />
                      <small dir="auto">{itemName(entry, lang)}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <button
            type="button"
            className="mv-close"
            aria-label={rtl ? 'اقفل' : 'Close'}
            onClick={() => index.current?.close()}
          >
            <MenuIcon name="close" size={20} />
          </button>
        </div>
      </dialog>
      {loyalty && <div className="mv-story-loyalty">{loyalty}</div>}
    </div>
  );
}

/* ---- 08 Sidebar: sections fixed at the side, every item scrolling beside them ---- */
function SidebarBody({
  categories,
  lang,
  imageUrl,
  fit,
  open,
  quick,
  searching,
  focus,
  offers,
  search,
  loyalty,
  bestRow,
}: BodyProps) {
  const prefix = useId().replace(/\W/g, '');
  const rail = useRef<HTMLDivElement>(null);
  const spy = useSpy(categories, prefix, rail, true);
  useFocus(focus, (id) => spy.jump(id, false));
  return (
    <div className="mv-side-page">
      {offers}
      {bestRow}
      <div className={'mv-side' + (categories.length < 2 ? ' single' : '')}>
        <nav className="mv-rail" aria-label={ar(lang) ? 'أقسام المنيو' : 'Menu sections'}>
          <div className="mv-rail-list" ref={rail}>
            {search && <BarSearch lang={lang} search={search} />}
            {categories.map((category) => (
              <a
                key={category.id}
                href={'#' + spy.sectionId(category.id)}
                aria-current={spy.active === category.id || undefined}
                onClick={(event) => {
                  event.preventDefault();
                  spy.jump(category.id);
                }}
              >
                <span className="mv-rail-icon">
                  <MenuIcon name={categoryIcon(category)} size={24} />
                </span>
                <span className="mv-rail-name" dir="auto">
                  {menuText(category.name, lang)}
                </span>
              </a>
            ))}
          </div>
        </nav>
        <div className="mv-side-main">
          {!categories.length && <Empty lang={lang} searching={searching} />}
          {categories.map((category) => (
            <section key={category.id} id={spy.sectionId(category.id)} className="mv-section">
              <h2 dir="auto">{menuText(category.name, lang)}</h2>
              <ul className="mv-cards">
                {category.items.map((item) => (
                  <li
                    key={item.id}
                    className={
                      'mv-card' +
                      (item.available ? '' : ' unavailable') +
                      (pictured(item) ? '' : ' text-only')
                    }
                  >
                    <button type="button" className="mv-card-open" onClick={() => open(item)}>
                      {pictured(item) && (
                        <ProductImage
                          item={item}
                          imageUrl={imageUrl}
                          fit={fit}
                          className="mv-frame"
                        />
                      )}
                      <span className="mv-card-copy">
                        <strong dir="auto">{itemName(item, lang)}</strong>
                        {menuText(item.description, lang) && (
                          <small className="mv-row-note" dir="auto">
                            {menuText(item.description, lang)}
                          </small>
                        )}
                        <Price item={item} lang={lang} />
                        <Marks item={item} lang={lang} />
                      </span>
                    </button>
                    <AddButton item={item} lang={lang} quick={quick} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {loyalty}
        </div>
      </div>
    </div>
  );
}

/* ---- 09 Explore: a row per section, each moving on its own, and the whole section a tap away ---- */
function Shelf({
  category,
  lang,
  imageUrl,
  fit,
  open,
  quick,
  all,
}: {
  category: Category;
  lang: Language;
  imageUrl: ImageUrl;
  fit: ImageFit;
  open: (item: MenuItem) => void;
  quick?: (item: MenuItem) => void;
  all: () => void;
}) {
  const { items } = category;
  const name = menuText(category.name, lang);
  return (
    <section className="mv-shelf">
      <div className="mv-shelf-head">
        <h3 dir="auto">{name}</h3>
        {items.length > 2 && (
          <button type="button" className="mv-view-all" onClick={all}>
            {ar(lang) ? 'عرض الكل' : 'View all'}
            <span className="mv-flip">
              <MenuIcon name="arrow" size={16} />
            </span>
          </button>
        )}
      </div>
      <ul className="mv-shelf-track">
        {items.map((item) => (
          <li key={item.id} className={'mv-shot-card' + (item.available ? '' : ' unavailable')}>
            <button type="button" className="mv-tile-open" onClick={() => open(item)}>
              <ProductImage
                item={item}
                imageUrl={imageUrl}
                fit={fit}
                icon={categoryIcon(category)}
                label={itemName(item, lang)}
                className="mv-frame"
              />
              <span className="mv-tile-copy">
                <strong dir="auto">{itemName(item, lang)}</strong>
                <Price item={item} lang={lang} />
                <Marks item={item} lang={lang} />
              </span>
            </button>
            <AddButton item={item} lang={lang} quick={quick} className="mv-plus on-frame" />
          </li>
        ))}
      </ul>
    </section>
  );
}
function ExploreBody({
  categories,
  lang,
  imageUrl,
  fit,
  open,
  quick,
  query,
  setQuery,
  searching,
  title,
  focus,
  offers,
  loyalty,
}: BodyProps) {
  const [all, setAll] = useState('');
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) setAll(focus.id);
  }, [focus?.seq]);
  const whole = categories.find((category) => category.id === all);
  const show = (id: string) => {
    setAll(id);
    top.current?.scrollIntoView({ block: 'start' });
  };
  return (
    <div className="mv-explore" ref={top}>
      {whole ? (
        <>
          <button type="button" className="mv-back-link" onClick={() => setAll('')}>
            <span className="mv-flip">
              <MenuIcon name="back" size={18} />
            </span>
            {ar(lang) ? 'اكتشف' : 'Explore'}
          </button>
          <h2 className="mv-big-title start" dir="auto">
            {menuText(whole.name, lang)}
          </h2>
          <ul className="mv-gallery">
            {whole.items.map((item) => (
              <li key={item.id} className={'mv-tile' + (item.available ? '' : ' unavailable')}>
                <button type="button" className="mv-tile-open" onClick={() => open(item)}>
                  <ProductImage
                    item={item}
                    imageUrl={imageUrl}
                    fit={fit}
                    icon={categoryIcon(whole)}
                    label={itemName(item, lang)}
                    className="mv-frame"
                  />
                  <span className="mv-tile-copy">
                    <strong dir="auto">{itemName(item, lang)}</strong>
                    <Price item={item} lang={lang} />
                  </span>
                </button>
                <AddButton item={item} lang={lang} quick={quick} className="mv-plus on-frame" />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <h2 className="mv-big-title start">
            <bdi>{title || (ar(lang) ? 'اكتشف' : 'Explore')}</bdi>
          </h2>
          <label className="mv-find">
            <MenuIcon name="search" size={20} />
            <span className="sr-only">{ar(lang) ? 'ابحث في المنيو' : 'Search the menu'}</span>
            <input
              type="search"
              value={query}
              placeholder={ar(lang) ? 'دوّر على مشروب أو أكلة…' : 'Search drinks, food…'}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          {!searching && categories.length > 1 && (
            <Chips
              label={ar(lang) ? 'أقسام المنيو' : 'Menu sections'}
              options={categories.map((entry) => ({
                id: entry.id,
                name: menuText(entry.name, lang),
              }))}
              current=""
              pick={show}
            />
          )}
          {offers}
          {!categories.length && <Empty lang={lang} searching={searching} />}
          {categories.map((category) => (
            <Shelf
              key={category.id}
              category={category}
              lang={lang}
              imageUrl={imageUrl}
              fit={fit}
              open={open}
              quick={quick}
              all={() => show(category.id)}
            />
          ))}
        </>
      )}
      {loyalty}
    </div>
  );
}

/* ---- 10 Swipe & Pick: like to save, skip, undo; or the same items as a plain list ---- */
function SwipeBody({
  categories,
  lang,
  imageUrl,
  fit,
  open,
  quick,
  searching,
  storeKey,
  focus,
  loyalty,
}: BodyProps) {
  const rtl = ar(lang);
  const [mode, setMode] = useState<'cards' | 'list'>('cards');
  const [picked, setPicked] = useState(focus?.id ?? 'all');
  const [saved, setSavedState] = useState<string[]>(() => {
    try {
      return storeKey ? (JSON.parse(sessionStorage.getItem(storeKey) ?? '[]') as string[]) : [];
    } catch {
      return [];
    }
  });
  const setSaved = (next: string[]) => {
    setSavedState(next);
    try {
      if (storeKey) sessionStorage.setItem(storeKey, JSON.stringify(next));
    } catch {
      // Private mode: saved until the page reloads.
    }
  };
  const tray = useRef<HTMLDialogElement>(null);
  const pool = (
    picked === 'all' ? categories : categories.filter((entry) => entry.id === picked)
  ).flatMap((category) => category.items.filter((item) => item.available));
  const everything = categories.flatMap((category) => category.items);
  const savedItems = saved.flatMap((id) => everything.filter((item) => item.id === id));
  const signature = picked + pool.map((item) => item.id).join();
  const [at, setAt] = useState(0);
  const [dx, setDx] = useState(0);
  const [leaving, setLeaving] = useState<-1 | 0 | 1>(0);
  const [note, setNote] = useState('');
  const start = useRef<number | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    setAt(0);
    setDx(0);
    setLeaving(0);
  }, [signature]);
  useEffect(() => {
    if (focus) setPicked(focus.id);
  }, [focus?.seq]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const item = pool[at];
  const below = pool[at + 1];
  const decide = (way: -1 | 1) => {
    if (!item || leaving) return;
    if (way === 1) {
      if (!saved.includes(item.id)) setSaved([...saved, item.id]);
      setNote((rtl ? 'اتحفظ: ' : 'Saved: ') + itemName(item, lang));
    } else setNote('');
    if (reducedMotion()) {
      setAt(at + 1);
      setDx(0);
      return;
    }
    setLeaving(way);
    timer.current = window.setTimeout(() => {
      setAt((value) => value + 1);
      setDx(0);
      setLeaving(0);
    }, 260);
  };
  const release = (event: PointerEvent<HTMLDivElement>) => {
    if (start.current === null) return;
    start.current = null;
    if (Math.abs(dx) > event.currentTarget.offsetWidth * 0.28) decide(dx > 0 ? 1 : -1);
    else {
      if (Math.abs(dx) < 6 && item) open(item);
      setDx(0);
    }
  };
  const card = (entry: MenuItem, top: boolean): ReactNode => {
    const shift = top ? (leaving ? leaving * 420 : dx) : 0;
    return (
      <div
        key={entry.id}
        className={
          'mv-swipe-card' +
          (top ? ' top' : ' under') +
          (start.current !== null && top ? ' dragging' : '')
        }
        style={top ? { transform: `translateX(${shift}px) rotate(${shift / 22}deg)` } : undefined}
        aria-hidden={!top || undefined}
        {...(top && {
          onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
            if (leaving) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            start.current = event.clientX;
            setDx(0);
          },
          onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
            if (start.current !== null) setDx(event.clientX - start.current);
          },
          onPointerUp: release,
          onPointerCancel: () => {
            start.current = null;
            setDx(0);
          },
        })}
      >
        <ProductImage
          item={entry}
          imageUrl={imageUrl}
          fit={fit}
          large={top}
          label={itemName(entry, lang)}
          className="mv-frame mv-swipe-art"
        />
        <span className="mv-swipe-copy">
          <strong dir="auto">{itemName(entry, lang)}</strong>
          <Price item={entry} lang={lang} />
          {menuText(entry.description, lang) && (
            <small dir="auto">{menuText(entry.description, lang)}</small>
          )}
          <Marks item={entry} lang={lang} />
        </span>
        {top && (
          <>
            <b
              className="mv-swipe-stamp add"
              style={{ opacity: Math.min(1, Math.max(0, shift / 90)) }}
            >
              {rtl ? 'عاجبني' : 'Like'}
            </b>
            <b
              className="mv-swipe-stamp skip"
              style={{ opacity: Math.min(1, Math.max(0, -shift / 90)) }}
            >
              {rtl ? 'عدّي' : 'Skip'}
            </b>
          </>
        )}
      </div>
    );
  };
  const savedButton = (
    <button
      type="button"
      className="mv-saved-button"
      disabled={!saved.length}
      onClick={() => tray.current?.showModal()}
    >
      <MenuIcon name="heart" size={18} />
      <span>{rtl ? 'المحفوظ' : 'Saved'}</span>
      <b>{saved.length}</b>
    </button>
  );
  return (
    <div className="mv-swipe">
      <div className="mv-swipe-top">
        <div className="mv-segment" role="group" aria-label={rtl ? 'طريقة العرض' : 'View'}>
          <button type="button" aria-pressed={mode === 'cards'} onClick={() => setMode('cards')}>
            {rtl ? 'كروت' : 'Cards'}
          </button>
          <button type="button" aria-pressed={mode === 'list'} onClick={() => setMode('list')}>
            {rtl ? 'قايمة' : 'List'}
          </button>
        </div>
        {savedButton}
      </div>
      {mode === 'list' ? (
        <>
          {!categories.length && <Empty lang={lang} searching={searching} />}
          {categories.map((category) => (
            <section key={category.id} className="mv-section">
              <h2 dir="auto">{menuText(category.name, lang)}</h2>
              <ul className="mv-rows">
                {category.items.map((entry) => (
                  <li key={entry.id} className={'mv-row' + (entry.available ? '' : ' unavailable')}>
                    <button type="button" className="mv-row-open" onClick={() => open(entry)}>
                      {pictured(entry) && (
                        <ProductImage
                          item={entry}
                          imageUrl={imageUrl}
                          fit={fit}
                          className="mv-frame thumb"
                        />
                      )}
                      <span className="mv-row-copy">
                        <strong dir="auto">{itemName(entry, lang)}</strong>
                        <span className="mv-row-meta">
                          <Price item={entry} lang={lang} />
                          <Marks item={entry} lang={lang} />
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="mv-heart"
                      aria-pressed={saved.includes(entry.id)}
                      aria-label={(rtl ? 'احفظ: ' : 'Save: ') + itemName(entry, lang)}
                      onClick={() =>
                        setSaved(
                          saved.includes(entry.id)
                            ? saved.filter((id) => id !== entry.id)
                            : [...saved, entry.id],
                        )
                      }
                    >
                      <MenuIcon name="heart" size={20} />
                    </button>
                    <AddButton item={entry} lang={lang} quick={quick} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      ) : (
        <>
          {categories.length > 1 && (
            <Chips
              label={rtl ? 'أقسام المنيو' : 'Menu sections'}
              options={[
                { id: 'all', name: rtl ? 'الكل' : 'All' },
                ...categories.map((entry) => ({ id: entry.id, name: menuText(entry.name, lang) })),
              ]}
              current={picked}
              pick={setPicked}
            />
          )}
          {!pool.length ? (
            <Empty lang={lang} searching={searching} />
          ) : item ? (
            <>
              <p className="mv-swipe-count">
                {rtl ? `${at + 1} من ${pool.length}` : `${at + 1} of ${pool.length}`}
              </p>
              <div className="mv-swipe-deck">
                {below && card(below, false)}
                {card(item, true)}
              </div>
              <div className="mv-swipe-buttons">
                <button type="button" disabled={!!leaving} onClick={() => decide(-1)}>
                  {rtl ? 'اللي بعده' : 'Next one'}
                </button>
                <button
                  type="button"
                  className="yes"
                  aria-label={(rtl ? 'عاجبني، احفظ: ' : 'I like it, save: ') + itemName(item, lang)}
                  disabled={!!leaving}
                  onClick={() => decide(1)}
                >
                  <MenuIcon name="heart" size={20} />
                  {rtl ? 'عاجبني' : 'I like it'}
                </button>
              </div>
              <p className="mv-swipe-hint" role="status">
                {note ||
                  (rtl
                    ? 'اللي بيعجبك بيتحفظ فوق، والضغط على الكارت بيفتحه'
                    : 'What you like is saved above; tap the card to open it')}
              </p>
            </>
          ) : (
            <div className="mv-swipe-end">
              <MenuIcon name="star" size={36} />
              <h3>{rtl ? 'شُفت كل الأصناف' : 'You’ve seen them all'}</h3>
              <button type="button" className="mv-main-button" onClick={() => setAt(0)}>
                <span>{rtl ? 'ابدأ من الأول' : 'Start over'}</span>
                <MenuIcon name="undo" size={18} />
              </button>
              {saved.length > 0 && (
                <button
                  type="button"
                  className="mv-ghost"
                  onClick={() => tray.current?.showModal()}
                >
                  {rtl ? 'شوف المحفوظ' : 'See saved items'}
                </button>
              )}
            </div>
          )}
        </>
      )}
      <dialog
        ref={tray}
        className="mv-dialog"
        aria-label={rtl ? 'المحفوظ' : 'Saved'}
        onClick={(event) => {
          if (event.target === event.currentTarget) tray.current?.close();
        }}
      >
        <div className="mv-dialog-body">
          <div className="mv-dialog-copy">
            <h3>{rtl ? 'المحفوظ' : 'Saved'}</h3>
            {!savedItems.length && <p>{rtl ? 'مفيش حاجة محفوظة.' : 'Nothing saved yet.'}</p>}
            <ul className="mv-rows">
              {savedItems.map((entry) => (
                <li key={entry.id} className={'mv-row' + (entry.available ? '' : ' unavailable')}>
                  <button
                    type="button"
                    className="mv-row-open"
                    onClick={() => {
                      tray.current?.close();
                      open(entry);
                    }}
                  >
                    {pictured(entry) && (
                      <ProductImage
                        item={entry}
                        imageUrl={imageUrl}
                        fit={fit}
                        className="mv-frame thumb"
                      />
                    )}
                    <span className="mv-row-copy">
                      <strong dir="auto">{itemName(entry, lang)}</strong>
                      <Price item={entry} lang={lang} />
                    </span>
                  </button>
                  <button
                    type="button"
                    className="mv-heart"
                    aria-pressed="true"
                    aria-label={(rtl ? 'شيل من المحفوظ: ' : 'Unsave: ') + itemName(entry, lang)}
                    onClick={() => setSaved(saved.filter((id) => id !== entry.id))}
                  >
                    <MenuIcon name="heart" size={20} />
                  </button>
                  <AddButton
                    item={entry}
                    lang={lang}
                    quick={
                      quick &&
                      ((chosen) => {
                        tray.current?.close();
                        quick(chosen);
                      })
                    }
                  />
                </li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            className="mv-close"
            aria-label={rtl ? 'اقفل' : 'Close'}
            onClick={() => tray.current?.close()}
          >
            <MenuIcon name="close" size={20} />
          </button>
        </div>
      </dialog>
      {loyalty}
    </div>
  );
}

/** The body of the menu in its template. */
export function StyleBody({ style, ...props }: BodyProps & { style: MenuStyle }) {
  switch (style) {
    case 'photo':
      return <PhotoBody {...props} />;
    case 'price':
      return <PriceBody {...props} />;
    case 'picks':
      return <PicksBody {...props} />;
    case 'carousel':
      return <CarouselBody {...props} />;
    case 'accordion':
      return <AccordionBody {...props} />;
    case 'build':
      return <BuildBody {...props} />;
    case 'stories':
      return <StoriesBody {...props} />;
    case 'sidebar':
      return <SidebarBody {...props} />;
    case 'explore':
      return <ExploreBody {...props} />;
    case 'swipe':
      return <SwipeBody {...props} />;
  }
}
