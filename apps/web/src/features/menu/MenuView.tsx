import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type {
  MenuBrand,
  MenuItem,
  MenuLoyalty,
  MenuOffer,
  MerchantMenu,
} from '../../../../../packages/contracts/src/merchant-menu.js';
import {
  activeOffers,
  addLine,
  formatPrice,
  linePrice,
  menuText,
  nameLines,
  searchKey,
  stampsText,
  type ListLine,
} from '../merchant-menu-format.js';
import { CustomerList, ItemChoice } from './CustomerList.js';
import { hasChoices, Marks, Picture, Price, type ImageUrl } from './menu-bits.js';
import { BuildSteps, StyleBody } from './MenuStyles.js';
import { Band, Blob, CornerTab, MenuIcon, Scene, Spark, Ticket, WaveTop } from './menu-art.js';
import {
  classicStyle,
  menuLook,
  menuStyle,
  menuThemeStyle,
  readableOn,
  type MenuStyle,
} from './menu-theme.js';
import './menu-fonts.css';
import './menu-view.css';

type Category = MerchantMenu['categories'][number];
/** The customer's own card in this shop, when this phone has one. */
export type MenuCard = { id: string; left: number; ready: boolean };

/** The nearest ancestor that scrolls (the owner's phone preview), or the page itself. */
function scrollParent(element: HTMLElement | null): HTMLElement | null {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (/(auto|scroll)/.test(overflowY) && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}
/** Short category names are set large; long ones shrink to stay on one or two lines. */
const headingSize = (name: string) => ({
  fontSize: Math.round(Math.max(24, Math.min(46, 520 / Math.max(1, Array.from(name).length)))),
});
const isArabic = (text: string) => /[\u0600-\u06ff]/.test(text);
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
  imageUrl: ImageUrl;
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

function Item({
  item,
  at,
  lang,
  style,
  imageUrl,
  open,
  add,
}: {
  item: MenuItem;
  at: number;
  lang: Language;
  style: MenuStyle;
  imageUrl: ImageUrl;
  open: (item: MenuItem) => void;
  add: (item: MenuItem) => void;
}) {
  const ar = lang === 'ar';
  const name = menuText(item.name, lang);
  const description = menuText(item.description, lang);
  const pictured = !!(item.cutout || item.image);
  return (
    <li
      className={
        'mv-item' + (item.available ? '' : ' unavailable') + (pictured ? '' : ' no-picture')
      }
    >
      <button type="button" className="mv-item-open" onClick={() => open(item)}>
        {style === 'photo' && (
          <span className={'mv-stage shape-' + (at % 4)}>
            {(item.cutout || !item.image) && <Blob at={at} />}
            {pictured ? (
              <Picture item={item} imageUrl={imageUrl} />
            ) : (
              <Price item={item} lang={lang} />
            )}
          </span>
        )}
        {style === 'picks' && pictured && (
          <span className="mv-stage">
            <Picture item={item} imageUrl={imageUrl} />
          </span>
        )}
        <span className="mv-item-copy">
          <strong dir="auto">{name}</strong>
          {style === 'price' && <i className="mv-leader" aria-hidden="true" />}
          {style === 'price' && <Price item={item} lang={lang} />}
          {style === 'price' && description && (
            <span className="mv-item-description" dir="auto">
              {description}
            </span>
          )}
          {style === 'picks' && <Price item={item} lang={lang} />}
          {style === 'photo' && pictured && <Price item={item} lang={lang} />}
          <Marks item={item} lang={lang} />
        </span>
      </button>
      {style === 'picks' && item.available && (
        <button
          type="button"
          className="mv-quick"
          aria-label={(ar ? 'ضيف لقايمتي: ' : 'Add to my list: ') + name}
          onClick={() => (hasChoices(item) ? open(item) : add(item))}
        >
          <span>
            <MenuIcon name="plus" size={20} />
          </span>
        </button>
      )}
    </li>
  );
}

/** The reward waiting in this shop: an invitation, the stamps left, or a gift that is ready. */
function Loyalty({
  loyalty,
  card,
  lang,
  style,
  linked,
}: {
  loyalty: MenuLoyalty;
  card?: MenuCard;
  lang: Language;
  style: MenuStyle;
  linked: boolean;
}) {
  const ar = lang === 'ar';
  const reward = <bdi>{loyalty.reward}</bdi>;
  const text = card?.ready ? (
    <>
      {ar ? 'هديتك جاهزة: ' : 'Your reward is ready: '}
      {reward}
    </>
  ) : card ? (
    <>
      {ar ? `فاضلك ${stampsText(card.left, lang)} على ` : `${stampsText(card.left, lang)} to go: `}
      {reward}
    </>
  ) : (
    <>
      {ar ? 'خد كارت الولاء، والهدية: ' : 'Get the loyalty card. Your reward: '}
      {reward}
    </>
  );
  const Tag = linked ? 'a' : 'div';
  return (
    <Tag
      className={'mv-loyalty' + (style === 'price' ? ' plain' : '')}
      {...(linked && { href: card ? '/customer/' + card.id : '/join/' + loyalty.slug })}
    >
      {style !== 'price' && <Ticket />}
      {card && !card.ready && card.left <= 4 && style !== 'price' ? (
        <span className="mv-stamps" aria-hidden="true">
          {Array.from({ length: card.left }, (_, at) => (
            <i key={at} />
          ))}
        </span>
      ) : (
        <MenuIcon name="gift" size={26} />
      )}
      <span className="mv-loyalty-text">{text}</span>
    </Tag>
  );
}

/** The shop's logo, or its name set large in two lines. Each line keeps its own direction. */
function ShopMark({
  brand,
  logoUrl,
  size,
  letters,
}: {
  brand: MenuBrand;
  logoUrl: string | null;
  size: number;
  letters: number;
}) {
  if (logoUrl) return <img className="mv-logo" src={logoUrl} alt={brand.name} />;
  const lines = nameLines(brand.name);
  // Arabic letters stand taller, so they are set a little smaller.
  const arabic = isArabic(brand.name);
  const most = arabic ? size * 0.86 : size;
  const longest = Math.max(...lines.map((line) => Array.from(line).length));
  return (
    <span
      className={'mv-name' + (arabic ? ' arabic' : '')}
      // Names longer than `letters` shrink to the same width.
      style={{ fontSize: Math.max(15, Math.min(most, (most * letters) / Math.max(1, longest))) }}
    >
      {lines.map((line) => (
        <bdi key={line}>{line} </bdi>
      ))}
    </span>
  );
}

const readList = (key: string | undefined, items: Map<string, MenuItem>): ListLine[] => {
  if (!key) return [];
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? '[]') as ListLine[];
    return saved.filter((line) => {
      const item = items.get(line.item);
      // The menu may have changed since: only choices that still exist come back.
      return (
        item?.available &&
        line.count > 0 &&
        (item.sizes ? !!item.sizes[line.size] : line.size === 0) &&
        line.extras.every((extra) => item.extras?.[extra])
      );
    });
  } catch {
    return [];
  }
};

/** The one menu view used by the public QR page and the owner's preview. */
export function MenuView({
  menu,
  lang,
  brand,
  imageUrl,
  logoUrl,
  actions,
  today,
  loyalty,
  card,
  listKey,
  live = false,
}: {
  menu: MerchantMenu;
  lang: Language;
  brand: MenuBrand;
  imageUrl: ImageUrl;
  logoUrl: string | null;
  /** Shown in the header, like the language switch. */
  actions?: ReactNode;
  today?: string;
  loyalty?: MenuLoyalty | null;
  card?: MenuCard;
  /** Where this phone keeps "My list" until the tab closes. */
  listKey?: string;
  /** The customers' page: links work. The owner's preview only shows them. */
  live?: boolean;
}) {
  const ar = lang === 'ar';
  const style = menuStyle(menu.layout);
  const look = menuLook(menu, brand);
  const root = useRef<HTMLElement>(null);
  const nav = useRef<HTMLElement>(null);
  const itemDialog = useRef<HTMLDialogElement>(null);
  const listDialog = useRef<HTMLDialogElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const prefix = useId();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState('');
  const tapped = useRef(0);
  const [openedId, setOpenedId] = useState<string>();
  const items = new Map(
    menu.categories.flatMap((category) => category.items.map((item) => [item.id, item] as const)),
  );
  const [stored, setStored] = useState<ListLine[]>(() => readList(listKey, items));
  // In the preview the owner may delete an item that is in the list.
  const lines = stored.filter((line) => items.has(line.item));
  const setLines = (next: ListLine[]) => {
    setStored(next);
    if (!next.length) listDialog.current?.close();
    try {
      if (listKey) sessionStorage.setItem(listKey, JSON.stringify(next));
    } catch {
      // Private mode: the list lives until the page reloads.
    }
  };
  const count = lines.reduce((total, line) => total + line.count, 0);
  const total = lines.reduce((sum, line) => {
    const item = items.get(line.item);
    return item ? sum + linePrice(item, line) * line.count : sum;
  }, 0);
  const classic = classicStyle(style);
  const needle = searchKey(query);
  const offers = activeOffers(menu, today);
  const all = [...items.values()];
  const ready = all.filter((item) => item.available);
  // House Picks opens on one item: the featured one, else the first with a picture, else the first.
  const cover =
    style === 'picks' && !offers.length
      ? (ready.find((item) => item.featured && (item.cutout || item.image)) ??
        ready.find((item) => item.featured) ??
        ready.find((item) => item.tags?.includes('best') && (item.cutout || item.image)) ??
        ready.find((item) => item.cutout) ??
        ready.find((item) => item.image) ??
        ready[0])
      : undefined;
  const categories: Category[] = menu.categories
    .map((category) => ({
      ...category,
      items: category.items.filter((item) =>
        needle
          ? [category.name, item.name, item.description].some((text) =>
              [text.ar, text.en].some((value) => searchKey(value).includes(needle)),
            )
          : // Already on the cover; a category never disappears because of it.
            item !== cover || category.items.length === 1,
      ),
    }))
    .filter((category) => category.items.length);
  const title = menuText(menu.title, lang);
  const description = menuText(menu.description, lang);
  // "1980 Coffee" under a 1980 Coffee logo says nothing new; "Ramadan menu" does.
  const [titleKey, brandKey] = [searchKey(title), searchKey(brand.name)];
  const showTitle = !!titleKey && !titleKey.includes(brandKey) && !brandKey.includes(titleKey);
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
    setOpenedId(item.id);
    itemDialog.current?.showModal();
  };
  const opened = openedId ? items.get(openedId) : undefined;
  const openedName = opened ? menuText(opened.name, lang) : '';
  const add = (line: ListLine) => setLines(addLine(lines, line));
  /** Straight into the list, or open first when there is a size or extra to choose. */
  const quick = (item: MenuItem) =>
    hasChoices(item) ? open(item) : add({ item: item.id, size: 0, extras: [], count: 1 });
  const closeButton = (dialog: { current: HTMLDialogElement | null }) => (
    <button
      type="button"
      className="mv-close"
      aria-label={ar ? 'اقفل' : 'Close'}
      onClick={() => dialog.current?.close()}
    >
      <MenuIcon name="close" size={20} />
    </button>
  );
  const ticket = loyalty && (
    <div className="mv-loyalty-row">
      <Loyalty loyalty={loyalty} card={card} lang={lang} style={style} linked={live} />
    </div>
  );
  const carousel = offers.length > 0 && (
    <OfferCarousel
      offers={offers}
      autoplay={menu.autoplay !== false}
      lang={lang}
      imageUrl={imageUrl}
    />
  );
  const searchField = (
    <label className="mv-search">
      <span className="sr-only">{ar ? 'ابحث في المنيو' : 'Search the menu'}</span>
      <input
        ref={searchInput}
        type="search"
        value={query}
        placeholder={ar ? 'دوّر على صنف…' : 'Search for an item…'}
        onChange={(event) => setQuery(event.target.value)}
      />
    </label>
  );
  const intro = (showTitle || description) && (
    <div className="mv-intro">
      {showTitle && <p className="mv-title">{title}</p>}
      {description && <p dir="auto">{description}</p>}
    </div>
  );
  return (
    <article
      ref={root}
      className={
        'menu-view style-' +
        style +
        (logoUrl ? ' has-logo' : '') +
        (readableOn(look.surface) === '#ffffff' ? ' dark-page' : '')
      }
      style={menuThemeStyle(look, menu.lettering === 'shop' ? undefined : style)}
      lang={lang}
      dir={ar ? 'rtl' : 'ltr'}
    >
      <header className={'mv-head' + (cover ? ' with-cover' : '')}>
        {cover &&
          (cover.image && !cover.cutout ? (
            <>
              <img className="mv-cover-photo" src={imageUrl(cover.image)} alt="" />
              <span className="mv-scrim" />
            </>
          ) : (
            <Scene id={prefix.replace(/\W/g, '')} stand={!!cover.cutout} />
          ))}
        {cover?.cutout && (
          <span className="mv-cover-product">
            <Picture item={cover} imageUrl={imageUrl} large />
          </span>
        )}
        {style === 'photo' && <WaveTop />}
        {(style === 'picks' || (style === 'photo' && logoUrl)) && <CornerTab />}
        <h1>
          <ShopMark
            brand={brand}
            logoUrl={logoUrl}
            size={style === 'price' ? 62 : style === 'photo' ? 38 : classic ? 32 : 30}
            letters={style === 'price' ? 9 : 6.4}
          />
        </h1>
        <div className="mv-actions">
          {actions}
          <button
            type="button"
            hidden={style === 'explore'}
            aria-label={ar ? 'ابحث في المنيو' : 'Search the menu'}
            aria-expanded={searching}
            onClick={() => {
              setSearching(!searching);
              setQuery('');
              if (!searching) setTimeout(() => searchInput.current?.focus());
            }}
          >
            <MenuIcon name={searching ? 'close' : 'search'} />
          </button>
        </div>
        {cover && (
          <button
            type="button"
            className={
              'mv-cover-copy' +
              (cover.cutout || cover.image ? '' : ' full') +
              (isArabic(menuText(cover.name, lang)) ? ' arabic' : '')
            }
            onClick={() => open(cover)}
          >
            <strong dir="auto">{menuText(cover.name, lang)}</strong>
            <Price item={cover} lang={lang} />
          </button>
        )}
      </header>
      {classic ? (
        <>
          {style === 'picks' && carousel}
          {intro}
          {searching && searchField}
          {style === 'picks' && ticket}
          {style !== 'picks' && carousel}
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
            {categories.map((category, index) => (
              <Fragment key={category.id}>
                <section id={sectionId(category)} className="mv-section">
                  <h2
                    style={
                      style === 'picks' ? undefined : headingSize(menuText(category.name, lang))
                    }
                  >
                    {style === 'photo' && <Band />}
                    <bdi>
                      {menuText(category.name, lang)}
                      {style === 'photo' && <Spark />}
                    </bdi>
                  </h2>
                  <ul className="mv-items">
                    {category.items.map((item, at) => (
                      <Item
                        key={item.id}
                        item={item}
                        at={at}
                        lang={lang}
                        style={style}
                        imageUrl={imageUrl}
                        open={open}
                        add={(entry) => add({ item: entry.id, size: 0, extras: [], count: 1 })}
                      />
                    ))}
                  </ul>
                </section>
                {style === 'photo' && index === 0 && ticket}
              </Fragment>
            ))}
            {style === 'price' && ticket}
          </div>
        </>
      ) : (
        <>
          {style !== 'stories' && intro}
          {searching && style !== 'explore' && searchField}
          {style !== 'stories' && carousel}
          <div className="mv-body">
            <StyleBody
              style={style}
              categories={categories}
              offers={offers}
              lang={lang}
              imageUrl={imageUrl}
              open={open}
              quick={quick}
              paused={!!openedId}
              searching={!!needle}
              query={query}
              setQuery={setQuery}
              title={showTitle ? title : ''}
              openList={() => listDialog.current?.showModal()}
              listCount={count}
            />
            {ticket}
          </div>
        </>
      )}
      {count > 0 && (
        <div className="mv-list-bar">
          <button
            type="button"
            className="mv-main-button"
            onClick={() => listDialog.current?.showModal()}
          >
            <span>{ar ? 'قايمتي' : 'My list'}</span>
            {classic ? (
              <b>{count}</b>
            ) : (
              <span className="mv-list-sum">
                <b>{count}</b>
                <bdi>{formatPrice(total, lang)}</bdi>
              </span>
            )}
          </button>
        </div>
      )}
      <dialog
        ref={itemDialog}
        className="mv-dialog"
        aria-label={openedName}
        onClose={() => setOpenedId(undefined)}
        onClick={(event) => {
          if (event.target === event.currentTarget) itemDialog.current?.close();
        }}
      >
        {opened && style === 'build' && (
          <div className="mv-dialog-body">
            <BuildSteps
              key={opened.id}
              item={opened}
              lang={lang}
              imageUrl={imageUrl}
              add={(line) => {
                add(line);
                itemDialog.current?.close();
              }}
            />
            {closeButton(itemDialog)}
          </div>
        )}
        {opened && style !== 'build' && (
          <div className="mv-dialog-body">
            {(opened.cutout || opened.image) && (
              <div className="mv-stage">
                {opened.cutout && <Blob at={Math.max(0, all.indexOf(opened))} />}
                <Picture item={opened} imageUrl={imageUrl} large />
              </div>
            )}
            <div className="mv-dialog-copy">
              <h3 dir="auto">{openedName}</h3>
              <Price item={opened} lang={lang} />
              {opened.available && <Marks item={opened} lang={lang} />}
              {menuText(opened.description, lang) && (
                <p dir="auto">{menuText(opened.description, lang)}</p>
              )}
              <ItemChoice
                key={opened.id}
                item={opened}
                lang={lang}
                add={(line) => {
                  add(line);
                  itemDialog.current?.close();
                }}
              />
            </div>
            {closeButton(itemDialog)}
          </div>
        )}
      </dialog>
      <dialog
        ref={listDialog}
        className="mv-dialog"
        aria-label={ar ? 'قايمتي' : 'My list'}
        onClick={(event) => {
          if (event.target === event.currentTarget) listDialog.current?.close();
        }}
      >
        <div className="mv-dialog-body">
          <CustomerList lines={lines} items={items} lang={lang} change={setLines} />
          {closeButton(listDialog)}
        </div>
      </dialog>
    </article>
  );
}
