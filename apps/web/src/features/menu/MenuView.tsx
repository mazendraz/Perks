import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type {
  MenuBrand,
  MenuItem,
  MenuLoyalty,
  MerchantMenu,
} from '../../../../../packages/contracts/src/merchant-menu.js';
import {
  activeOffers,
  addLine,
  bestSellers,
  clockNow,
  formatPrice,
  hasChoices,
  homeSections,
  lineFits,
  linePrice,
  menuText,
  openSections,
  priceNoteText,
  searchKey,
  type ListLine,
} from '../merchant-menu-format.js';
import { CustomerList, type OrderBranch } from './CustomerList.js';
import { priceMenuOrder } from '../../../../../packages/contracts/src/menu-order-price.js';
import type { MenuEvent } from './menu-track.js';
import {
  clearDetails,
  keepOrders,
  savedOrders,
  stampWaiting,
  type MenuOrdering,
  type SentOrder,
} from './menu-order.js';
import { SentOrders } from './SentOrders.js';
import { ItemDetails, ItemPrices, ItemSteps } from './ItemDetails.js';
import { MenuIcon } from './menu-art.js';
import {
  AddButton,
  categoryIcon,
  CountBadge,
  Marks,
  OrderCounts,
  pictured,
  Price,
  ProductImage,
  type ImageUrl,
} from './menu-bits.js';
import { MenuHome } from './MenuHome.js';
import {
  Loyalty,
  OfferCarousel,
  OfferStories,
  scroller,
  ShopMark,
  Suggest,
  type MenuCard,
} from './MenuParts.js';
import { StyleBody } from './MenuStyles.js';
import { lookStyle, menuLook, menuStyle, menuThemeStyle, readableOn } from './menu-theme.js';

export type { MenuCard };
type Category = MerchantMenu['categories'][number];

const readList = (key: string | undefined, items: Map<string, MenuItem>): ListLine[] => {
  if (!key) return [];
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? '[]') as ListLine[];
    // The menu may have changed since: only choices that still exist come back.
    return saved.filter((line) => lineFits(items.get(line.item), line));
  } catch {
    return [];
  }
};

/**
 * The one menu used by the public QR page and the owner's preview: the first page (when the shop
 * has one), the template's browsing, the open item and the customer's order.
 */
export function MenuView({
  menu: whole,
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
  onEvent,
  ordering,
  orders,
  branches,
  branch,
  chooseBranch,
  onStale,
  onStamped,
  table,
}: {
  menu: MerchantMenu;
  lang: Language;
  brand: MenuBrand;
  imageUrl: ImageUrl;
  logoUrl: string | null;
  /** Shown in the top bar, like the language switch. */
  actions?: ReactNode;
  today?: string;
  loyalty?: MenuLoyalty | null;
  card?: MenuCard;
  /** Where this phone keeps the order until the tab closes. */
  listKey?: string;
  /** The customers' page: links work. The owner's preview only shows them. */
  live?: boolean;
  /** The customers' page counts item views and confirmed orders; the preview counts nothing. */
  onEvent?: (event: MenuEvent) => void;
  /** The server's answer, for customers and the owner's preview alike. False: nothing about
   *  ordering is drawn, in any template. */
  ordering: boolean;
  /** The live menu sends the order to the shop and follows it here. The owner's preview has
   *  everything but this. */
  orders?: MenuOrdering;
  /** Where the order goes: the branch from the QR, or the customer's pick among these. */
  branches?: OrderBranch[];
  branch?: string;
  chooseBranch?: (id: string) => void;
  /** The menu changed under an order being sent: load it again. */
  onStale?: () => void;
  /** A stamp was added to the customer's card: show its new balance. */
  onStamped?: () => void;
  /** The table printed on the QR this page was opened from. */
  table?: string;
}) {
  const ar = lang === 'ar';
  // A section with hours (breakfast) comes and goes by itself on the customers' page; the owner's
  // preview always shows all of them.
  const [clock, setClock] = useState(clockNow);
  const timed = live && whole.categories.some((category) => category.hours);
  useEffect(() => {
    if (!timed) return;
    const timer = setInterval(() => setClock(clockNow()), 30_000);
    return () => clearInterval(timer);
  }, [timed]);
  const menu = useMemo(() => (timed ? openSections(whole, clock) : whole), [whole, timed, clock]);
  const style = menuStyle(menu.layout);
  const look = menuLook(menu, brand);
  const settings = menu.look ?? {};
  const fit = settings.fit ?? 'auto';
  const hasHome = settings.start === 'home';
  const root = useRef<HTMLElement>(null);
  const itemDialog = useRef<HTMLDialogElement>(null);
  const listDialog = useRef<HTMLDialogElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [openedId, setOpenedId] = useState<string>();
  const [home, setHome] = useState(hasHome);
  const [focus, setFocus] = useState<{ id: string; seq: number }>();
  const homeScroll = useRef(0);
  useEffect(() => setHome(hasHome), [hasHome]);
  // Another template picked in the editor shows from its top. A customer's menu never changes
  // template while open.
  const shownStyle = useRef(style);
  useEffect(() => {
    if (shownStyle.current === style) return;
    shownStyle.current = style;
    (scroller(root.current) ?? document.scrollingElement)?.scrollTo({ top: 0 });
  }, [style]);
  const items = new Map(
    menu.categories.flatMap((category) => category.items.map((item) => [item.id, item] as const)),
  );
  const [stored, setStored] = useState<ListLine[]>(() => readList(listKey, items));
  // In the preview the owner may delete or change an item that is in the order.
  const lines = stored.filter((line) => lineFits(items.get(line.item), line));
  // Items the shop took off or sold out while they were in the order: said by name, then forgotten,
  // so they never come back on their own when the item returns.
  const [dropped, setDropped] = useState<string[]>([]);
  useEffect(() => {
    if (!listKey || stored.length === lines.length) return;
    const gone = stored.filter((line) => !lines.includes(line));
    setDropped((names) => [
      ...new Set([
        ...names,
        ...gone.map((line) => {
          const item = items.get(line.item);
          return item ? menuText(item.name, lang) : lang === 'ar' ? 'صنف من طلبك' : 'an item';
        }),
      ]),
    ]);
    keepLines(lines);
  }, [menu]);
  const setLines = (next: ListLine[]) => {
    setDropped([]);
    keepLines(next);
    if (!next.length) listDialog.current?.close();
  };
  const keepLines = (next: ListLine[]) => {
    setStored(next);
    try {
      if (listKey) sessionStorage.setItem(listKey, JSON.stringify(next));
    } catch {
      // Private mode: the order lives until the page reloads.
    }
  };
  const [sent, setSent] = useState<SentOrder[]>(() => (orders ? savedOrders(orders.code) : []));
  const updateSent = (change: (list: SentOrder[]) => SentOrder[]) =>
    setSent((list) => {
      const next = change(list);
      if (orders) keepOrders(orders.code, next);
      return next;
    });
  // The last send got no answer (the network dropped, the page was reloaded): ask whether it
  // arrived before the customer sends it again.
  useEffect(() => {
    if (!orders) return;
    let active = true;
    void orders.recover().then((found) => {
      if (!active || !found) return;
      const order = { ...found.order, lines: priceMenuOrder(menu, found.lines)?.lines };
      updateSent((list) => [order, ...list.filter((entry) => entry.id !== order.id)]);
      setLines([]);
      clearDetails(orders.code);
    });
    return () => {
      active = false;
    };
  }, [orders]);
  const count = lines.reduce((total, line) => total + line.count, 0);
  const total = lines.reduce(
    (sum, line) => sum + linePrice(items.get(line.item)!, line) * line.count,
    0,
  );
  const needle = searchKey(query);
  const offers = activeOffers(menu, today);
  const sections = homeSections(menu);
  const sectionOn = (kind: string) => sections.some((entry) => entry.kind === kind && entry.on);
  const best = bestSellers(menu);
  const fresh = [...items.values()]
    .filter((item) => item.available && item.tags?.includes('new') && pictured(item))
    .slice(0, 8);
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
  const title = menuText(menu.title, lang);
  const description = menuText(menu.description, lang);
  // "1980 Coffee" under a 1980 Coffee logo says nothing new; "Ramadan menu" does.
  const [titleKey, brandKey] = [searchKey(title), searchKey(brand.name)];
  const showTitle = !!titleKey && !titleKey.includes(brandKey) && !brandKey.includes(titleKey);

  const open = (item: MenuItem) => {
    onEvent?.({ kind: 'item', itemId: item.id });
    setOpenedId(item.id);
    itemDialog.current?.showModal();
  };
  const opened = openedId ? items.get(openedId) : undefined;
  const add = (line: ListLine) => setLines(addLine(lines, line));
  const inOrder = {
    count: (id: string) =>
      lines.reduce((sum, line) => sum + (line.item === id ? line.count : 0), 0),
    change: (item: MenuItem, by: 1 | -1) => {
      if (by === 1) return add({ item: item.id, size: 0, extras: [], count: 1 });
      const last = lines.map((line) => line.item).lastIndexOf(item.id);
      setLines(
        lines.flatMap((line, index) =>
          index !== last ? [line] : line.count > 1 ? [{ ...line, count: line.count - 1 }] : [],
        ),
      );
    },
  };
  const priceNote = priceNoteText(menu.priceNote, lang);
  const quick = ordering
    ? (item: MenuItem) =>
        hasChoices(item) ? open(item) : add({ item: item.id, size: 0, extras: [], count: 1 })
    : undefined;
  const page = () => scroller(root.current) ?? document.scrollingElement;
  const leaveHome = (id?: string) => {
    homeScroll.current = page()?.scrollTop ?? 0;
    setHome(false);
    setFocus(id ? { id, seq: (focus?.seq ?? 0) + 1 } : undefined);
    setQuery('');
    setSearching(false);
  };
  const goCategory = (id: string) => leaveHome(id);
  const goHome = () => {
    setHome(true);
    setFocus(undefined);
    // Back where the customer left the first page.
    requestAnimationFrame(() => page()?.scrollTo({ top: homeScroll.current }));
  };
  // The dock covers the end of the page: the page ends below it, however tall it is now.
  const dock = useRef<HTMLDivElement>(null);
  const docked = sent.length > 0 || (ordering && count > 0);
  useEffect(() => {
    const element = dock.current;
    if (!element || !root.current) return;
    const measure = () => root.current?.style.setProperty('--m-dock', element.offsetHeight + 'px');
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.current?.style.removeProperty('--m-dock');
    };
  }, [docked]);
  // Once the top bar has scrolled away, the bar of section names carries the search.
  const top = useRef<HTMLElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!top.current) return setScrolled(false);
    const observer = new IntersectionObserver(([entry]) => setScrolled(!entry!.isIntersecting));
    observer.observe(top.current);
    return () => observer.disconnect();
  }, [home, style]);
  const findFromBar = () => {
    page()?.scrollTo({ top: 0 });
    setSearching(true);
    setTimeout(() => searchInput.current?.focus());
  };
  const wasHome = useRef(home);
  useEffect(() => {
    // Opening a section from the first page starts at the top of the template.
    if (wasHome.current && !home) page()?.scrollTo({ top: 0 });
    wasHome.current = home;
  }, [home]);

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
  // Signing up from here carries the order whose stamp waits, and the language on screen.
  const joinLink = (order?: SentOrder) =>
    '/join/' +
    loyalty?.slug +
    '?lang=' +
    lang +
    (order ? '&menu=' + order.code + '&order=' + order.id : '');
  const loyaltyCard = loyalty && (
    <Loyalty
      loyalty={loyalty}
      card={card}
      lang={lang}
      href={
        live
          ? card
            ? '/customer/' + card.id + '?lang=' + lang
            : joinLink(sent.find(stampWaiting))
          : undefined
      }
      plain={style === 'price'}
    />
  );
  const searchField = (
    <label className="mv-search">
      <MenuIcon name="search" size={20} />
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
  // These templates print the menu's name themselves, larger.
  const ownTitle = !home && ['accordion', 'build', 'explore'].includes(style);
  // While browsing, it stands beside the shop's name in the bar.
  const barTitle = !home && showTitle && !ownTitle && style !== 'stories' ? title : '';
  const intro = ((home && showTitle) || description) && (
    <div className="mv-intro">
      {home && showTitle && <p className="mv-title">{title}</p>}
      {description && <p dir="auto">{description}</p>}
    </div>
  );
  const bar = (
    <>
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
      {actions}
      {ordering && (
        <button
          type="button"
          className="mv-cart"
          aria-label={(ar ? 'طلبك' : 'Your order') + (count ? ` (${count})` : '')}
          disabled={!count}
          onClick={() => listDialog.current?.showModal()}
        >
          <MenuIcon name="bag" />
          {count > 0 && <CountBadge count={count} />}
        </button>
      )}
    </>
  );
  const results = needle && (
    <section className="mv-results">
      {!categories.length ? (
        <p className="mv-empty" role="status">
          {ar ? 'مفيش أصناف بالاسم ده.' : 'No matching items.'}
        </p>
      ) : (
        <ul className="mv-rows">
          {categories.flatMap((category) =>
            category.items.map((item) => (
              <li key={item.id} className={'mv-row' + (item.available ? '' : ' unavailable')}>
                <button type="button" className="mv-row-open" onClick={() => open(item)}>
                  {pictured(item) && (
                    <ProductImage
                      item={item}
                      imageUrl={imageUrl}
                      fit={fit}
                      icon={categoryIcon(category)}
                      className="mv-frame thumb"
                    />
                  )}
                  <span className="mv-row-copy">
                    <strong dir="auto">{menuText(item.name, lang)}</strong>
                    <small className="mv-row-note" dir="auto">
                      {menuText(category.name, lang)}
                    </small>
                    <span className="mv-row-meta">
                      <Price item={item} lang={lang} />
                      <Marks item={item} lang={lang} />
                    </span>
                  </span>
                </button>
              </li>
            )),
          )}
        </ul>
      )}
    </section>
  );
  const suggest = settings.suggest && !needle && (
    <Suggest items={[...items.values()]} lang={lang} imageUrl={imageUrl} open={open} />
  );
  const bestRow = !hasHome && sectionOn('best') && !needle && best.length > 1 && (
    <section className="mv-home-section mv-best-band">
      <h2>{ar ? 'الأكتر طلبًا' : 'Best sellers'}</h2>
      <ul className="mv-best-row">
        {best.map((item) => (
          <li key={item.id} className="mv-best-card">
            <button type="button" className="mv-best-open" onClick={() => open(item)}>
              <ProductImage
                item={item}
                imageUrl={imageUrl}
                fit={fit}
                label={menuText(item.name, lang)}
                className="mv-frame"
              />
              <span className="mv-best-copy">
                <strong dir="auto">{menuText(item.name, lang)}</strong>
                <Price item={item} lang={lang} />
              </span>
            </button>
            <AddButton item={item} lang={lang} quick={quick} />
          </li>
        ))}
      </ul>
    </section>
  );
  // Steps lead to "add to order"; a display-only menu shows the item on one page.
  const steps = ordering && (style === 'build' || settings.customize === 'steps');
  return (
    <OrderCounts.Provider value={ordering ? inOrder : null}>
      <article
        ref={root}
        className={
          'menu-view style-' +
          style +
          (logoUrl ? ' has-logo' : '') +
          (readableOn(look.surface) === '#ffffff' ? ' dark-page' : '') +
          (settings.density === 'compact' ? ' compact' : '') +
          (settings.character ? ' char-' + settings.character : '') +
          (home ? ' at-home' : '')
        }
        style={{
          ...menuThemeStyle(
            look,
            menu.lettering === 'shop' ? undefined : style,
            menu.lettering === 'shop' ? undefined : settings.character,
          ),
          ...lookStyle(settings),
        }}
        lang={lang}
        dir={ar ? 'rtl' : 'ltr'}
      >
        {home ? (
          <MenuHome
            menu={menu}
            brand={brand}
            logoUrl={logoUrl}
            lang={lang}
            imageUrl={imageUrl}
            fit={fit}
            items={items}
            offers={offers}
            best={best}
            loyalty={loyaltyCard}
            heroImage={settings.heroImage ?? null}
            intro={intro}
            actions={bar}
            search={
              (searching || style === 'explore') && (
                <>
                  {searchField}
                  {results}
                </>
              )
            }
            finding={!!needle}
            suggest={suggest}
            style={style}
            open={open}
            quick={quick}
            goCategory={goCategory}
            browse={() => leaveHome()}
          />
        ) : (
          <>
            <header className="mv-top" ref={top}>
              {hasHome ? (
                <button
                  type="button"
                  className="mv-home-button"
                  aria-label={ar ? 'الصفحة الأولى' : 'Menu home'}
                  onClick={goHome}
                >
                  <span className="mv-flip">
                    <MenuIcon name="back" />
                  </span>
                </button>
              ) : (
                <span className="mv-top-space" />
              )}
              <h1>
                <ShopMark
                  brand={brand}
                  logoUrl={logoUrl}
                  size={{ small: 20, medium: 24, large: 30 }[settings.logo ?? 'medium']}
                  line
                />
                {barTitle && <small dir="auto">{barTitle}</small>}
              </h1>
              <div className="mv-actions">{bar}</div>
            </header>
            {!hasHome && style !== 'stories' && intro}
            {searching && style !== 'explore' && searchField}
            {suggest}
            <div className="mv-body">
              <StyleBody
                style={style}
                categories={categories}
                lang={lang}
                imageUrl={imageUrl}
                fit={fit}
                open={open}
                quick={quick}
                searching={!!needle}
                query={query}
                setQuery={setQuery}
                title={showTitle ? title : ''}
                listCount={ordering ? count : 0}
                focus={focus}
                search={scrolled ? findFromBar : undefined}
                bestRow={bestRow}
                folded={!!settings.folded}
                offers={
                  hasHome ||
                  !sectionOn('offers') ||
                  style === 'stories' ||
                  needle ? null : settings.offers === 'stories' ? (
                    <OfferStories
                      offers={offers}
                      fresh={fresh}
                      lang={lang}
                      imageUrl={imageUrl}
                      items={items}
                      open={open}
                    />
                  ) : (
                    <OfferCarousel
                      offers={offers}
                      autoplay={menu.autoplay !== false}
                      lang={lang}
                      imageUrl={imageUrl}
                      items={items}
                      open={open}
                      cards={
                        settings.offers
                          ? settings.offers === 'cards'
                          : !['photo', 'picks', 'carousel'].includes(style)
                      }
                    />
                  )
                }
                offerList={!hasHome && sectionOn('offers') ? offers : []}
                loyalty={!hasHome && sectionOn('loyalty') && !needle ? loyaltyCard : null}
                best={best}
                storeKey={listKey && listKey + '.saved'}
              />
            </div>
          </>
        )}
        {priceNote && !(style === 'stories' && !home) && (
          <p className="mv-price-note foot">{priceNote}</p>
        )}
        {docked && (
          <div className="mv-dock" ref={dock}>
            {orders && (
              <SentOrders
                orders={orders}
                sent={sent}
                update={updateSent}
                lang={lang}
                card={card}
                joinLink={live && loyalty?.slug ? joinLink : undefined}
                onStamped={onStamped}
              />
            )}
            {ordering && count > 0 && (
              <div className="mv-list-bar">
                <button
                  type="button"
                  className="mv-main-button"
                  onClick={() => listDialog.current?.showModal()}
                >
                  <span>{ar ? 'شوف طلبك' : 'View order'}</span>
                  <span className="mv-list-sum">
                    <CountBadge count={count} />
                    <bdi>{formatPrice(total, lang)}</bdi>
                  </span>
                </button>
              </div>
            )}
          </div>
        )}
        <dialog
          ref={itemDialog}
          className={'mv-dialog' + (settings.customize === 'page' && !steps ? ' page' : '')}
          aria-label={opened ? menuText(opened.name, lang) : undefined}
          onClose={() => setOpenedId(undefined)}
          onClick={(event) => {
            if (event.target === event.currentTarget) itemDialog.current?.close();
          }}
        >
          {opened && (
            <div className="mv-dialog-body">
              {!ordering ? (
                <ItemPrices item={opened} lang={lang} imageUrl={imageUrl} fit={fit} />
              ) : steps ? (
                <ItemSteps
                  key={opened.id}
                  item={opened}
                  lang={lang}
                  imageUrl={imageUrl}
                  fit={fit}
                  notes={!!settings.notes}
                  add={(line) => {
                    add(line);
                    itemDialog.current?.close();
                  }}
                />
              ) : (
                <ItemDetails
                  key={opened.id}
                  item={opened}
                  lang={lang}
                  imageUrl={imageUrl}
                  fit={fit}
                  notes={!!settings.notes}
                  add={(line) => {
                    add(line);
                    itemDialog.current?.close();
                  }}
                />
              )}
              {closeButton(itemDialog)}
            </div>
          )}
        </dialog>
        {ordering && (
          <dialog
            ref={listDialog}
            className="mv-dialog"
            aria-label={ar ? 'طلبك' : 'Your order'}
            onClick={(event) => {
              if (event.target === event.currentTarget) listDialog.current?.close();
            }}
          >
            <div className="mv-dialog-body">
              {dropped.length > 0 && !lines.length && (
                <div className="mv-dialog-copy mv-dropped" role="alert">
                  <h3>{ar ? 'الصنف خلص' : 'Sold out'}</h3>
                  <p>
                    {ar
                      ? `${dropped.join('، ')} خلص وإنت بتطلب، فاتشال من طلبك. اختار حاجة تانية.`
                      : `${dropped.join(', ')} ran out while you were ordering, so it was taken off. Choose something else.`}
                  </p>
                  <button
                    type="button"
                    className="mv-main-button"
                    onClick={() => {
                      setDropped([]);
                      listDialog.current?.close();
                    }}
                  >
                    <span>{ar ? 'ارجع للمنيو' : 'Back to the menu'}</span>
                  </button>
                </div>
              )}
              {lines.length > 0 && (
                <CustomerList
                  dropped={dropped}
                  lines={lines}
                  items={items}
                  lang={lang}
                  change={setLines}
                  send={orders?.send}
                  nearest={orders?.nearest}
                  branches={branches}
                  branch={branch}
                  chooseBranch={chooseBranch}
                  onStale={onStale}
                  onSent={(order) => {
                    const bought = { ...order, lines: priceMenuOrder(menu, lines)?.lines };
                    updateSent((list) => [bought, ...list]);
                    setLines([]);
                  }}
                  detailsKey={orders?.code}
                  table={table}
                  priceNote={priceNote}
                  onConfirm={() =>
                    onEvent?.({
                      kind: 'order',
                      lines: lines.map((line) => ({ id: line.item, count: line.count })),
                    })
                  }
                />
              )}
              {closeButton(listDialog)}
            </div>
          </dialog>
        )}
      </article>
    </OrderCounts.Provider>
  );
}
