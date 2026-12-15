import { useEffect, useRef, useState, type ReactNode } from 'react';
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
  formatPrice,
  hasChoices,
  homeSections,
  lineFits,
  linePrice,
  menuText,
  searchKey,
  type ListLine,
} from '../merchant-menu-format.js';
import { errorText } from '../../api.js';
import { CustomerList, type OrderBranch } from './CustomerList.js';
import type { MenuEvent } from './menu-track.js';
import {
  finalStatus,
  keepOrder,
  savedOrder,
  stampRefusal,
  statusText,
  type MenuOrdering,
  type SentOrder,
} from './menu-order.js';
import { ItemDetails, ItemSteps } from './ItemDetails.js';
import { MenuIcon } from './menu-art.js';
import { categoryIcon, Marks, pictured, Price, ProductImage, type ImageUrl } from './menu-bits.js';
import { MenuHome } from './MenuHome.js';
import { Loyalty, OfferCarousel, scroller, ShopMark, type MenuCard } from './MenuParts.js';
import { StyleBody } from './MenuStyles.js';
import { lookStyle, menuLook, menuStyle, menuThemeStyle, readableOn } from './menu-theme.js';
import './menu-fonts.css';
import './menu-view.css';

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
  onEvent,
  ordering = true,
  orders,
  branches,
  branch,
  chooseBranch,
  onStale,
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
  /** False on a display-only menu: customers look and choose at the counter, with no order list. */
  ordering?: boolean;
  /** The live menu of a shop that takes orders: the order is sent to the shop and followed here. */
  orders?: MenuOrdering;
  /** Where the order goes: the branch from the QR, or the customer's pick among these. */
  branches?: OrderBranch[];
  branch?: string;
  chooseBranch?: (id: string) => void;
  /** The menu changed under an order being sent: load it again. */
  onStale?: () => void;
}) {
  const ar = lang === 'ar';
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
  // Picking another template in the editor shows that template, not the first page (which looks
  // the same in every template). A customer's menu never changes template while open.
  const shownStyle = useRef(style);
  useEffect(() => {
    if (shownStyle.current === style) return;
    shownStyle.current = style;
    setHome(false);
    (scroller(root.current) ?? document.scrollingElement)?.scrollTo({ top: 0 });
  }, [style]);
  const items = new Map(
    menu.categories.flatMap((category) => category.items.map((item) => [item.id, item] as const)),
  );
  const [stored, setStored] = useState<ListLine[]>(() => readList(listKey, items));
  // In the preview the owner may delete or change an item that is in the order.
  const lines = stored.filter((line) => lineFits(items.get(line.item), line));
  const setLines = (next: ListLine[]) => {
    setStored(next);
    if (!next.length) listDialog.current?.close();
    try {
      if (listKey) sessionStorage.setItem(listKey, JSON.stringify(next));
    } catch {
      // Private mode: the order lives until the page reloads.
    }
  };
  const [sent, setSent] = useState<SentOrder | null>(() =>
    orders ? savedOrder(orders.code) : null,
  );
  const sentId = sent?.id;
  const sentOpen = !!sent && !finalStatus(sent.status);
  // When the last good answer came, and whether the latest check failed.
  const [checkedAt, setCheckedAt] = useState<number>();
  const [checkFailed, setCheckFailed] = useState(false);
  const [checkRun, checkAgain] = useState(0);
  // Follow the sent order while it is open: every few seconds while the page is in view.
  useEffect(() => {
    if (!orders || !sent || !sentOpen) return;
    let active = true;
    const check = async () => {
      if (document.hidden) return;
      try {
        const now = await orders.status(sent);
        if (!active) return;
        setCheckedAt(Date.now());
        setCheckFailed(false);
        setSent((current) => {
          if (
            !current ||
            current.id !== now.id ||
            (current.status === now.status &&
              current.paid === now.paid &&
              current.stamped === now.stamped)
          )
            return current;
          const next = {
            ...current,
            status: now.status,
            paid: now.paid,
            stamped: now.stamped,
            branchName: now.branchName ?? current.branchName,
          };
          keepOrder(orders.code, next);
          if (now.status === 'ready' && current.status !== 'ready')
            navigator.vibrate?.([120, 80, 120]);
          return next;
        });
      } catch {
        // Shown on the order as "not updated"; the next tick tries again.
        if (active) setCheckFailed(true);
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 5000);
    const back = () => void check();
    window.addEventListener('online', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('online', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [orders, sentId, sentOpen, checkRun]);
  const [stamping, setStamping] = useState(false);
  const [stampNote, setStampNote] = useState('');
  const addStamp = async () => {
    if (!orders || !sent || !card || stamping) return;
    setStamping(true);
    setStampNote('');
    try {
      const result = await orders.stamp(sent, card.id);
      if (result.outcome === 'awarded') {
        const next = { ...sent, stamped: true };
        keepOrder(orders.code, next);
        setSent(next);
        setStampNote(
          result.rewardEarned
            ? ar
              ? 'الختم اتضاف، وكسبت مكافأة! افتح كارتك.'
              : 'Stamp added, and you earned a reward! Open your card.'
            : ar
              ? 'الختم اتضاف على كارتك.'
              : 'The stamp was added to your card.',
        );
      } else {
        if (result.reason === 'already_stamped') {
          const next = { ...sent, stamped: true };
          keepOrder(orders.code, next);
          setSent(next);
        }
        setStampNote(stampRefusal(result.reason, ar));
      }
    } catch (error) {
      setStampNote(errorText(error, lang));
    } finally {
      setStamping(false);
    }
  };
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
  const quick = (item: MenuItem) =>
    !ordering || hasChoices(item)
      ? open(item)
      : add({ item: item.id, size: 0, extras: [], count: 1 });
  const page = () => scroller(root.current) ?? document.scrollingElement;
  const goCategory = (id: string) => {
    homeScroll.current = page()?.scrollTop ?? 0;
    setHome(false);
    setFocus({ id, seq: (focus?.seq ?? 0) + 1 });
    setQuery('');
    setSearching(false);
  };
  const goHome = () => {
    setHome(true);
    setFocus(undefined);
    // Back where the customer left the first page.
    requestAnimationFrame(() => page()?.scrollTo({ top: homeScroll.current }));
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
  const loyaltyCard = loyalty && (
    <Loyalty loyalty={loyalty} card={card} lang={lang} linked={live} plain={style === 'price'} />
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
  const intro = (showTitle || description) && (
    <div className="mv-intro">
      {showTitle && <p className="mv-title">{title}</p>}
      {description && <p dir="auto">{description}</p>}
    </div>
  );
  const bar = (
    <>
      <button
        type="button"
        hidden={!home && style === 'explore'}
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
          {count > 0 && <b>{count}</b>}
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
  // Steps lead to "add to order"; a display-only menu shows the item on one page.
  const steps = ordering && (style === 'build' || settings.customize === 'steps');
  return (
    <article
      ref={root}
      className={
        'menu-view style-' +
        style +
        (logoUrl ? ' has-logo' : '') +
        (readableOn(look.surface) === '#ffffff' ? ' dark-page' : '') +
        (settings.density === 'compact' ? ' compact' : '') +
        (home ? ' at-home' : '') +
        (ordering ? '' : ' view-only')
      }
      style={{
        ...menuThemeStyle(look, menu.lettering === 'shop' ? undefined : style),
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
            searching && (
              <>
                {searchField}
                {results}
              </>
            )
          }
          open={open}
          quick={quick}
          goCategory={goCategory}
        />
      ) : (
        <>
          <header className="mv-top">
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
              />
            </h1>
            <div className="mv-actions">{bar}</div>
          </header>
          {!hasHome && style !== 'stories' && intro}
          {searching && style !== 'explore' && searchField}
          <div className="mv-body">
            <StyleBody
              style={style}
              categories={categories}
              lang={lang}
              imageUrl={imageUrl}
              fit={fit}
              open={open}
              quick={quick}
              paused={!!openedId}
              searching={!!needle}
              query={query}
              setQuery={setQuery}
              title={showTitle ? title : ''}
              openList={() => listDialog.current?.showModal()}
              listCount={count}
              focus={focus}
              offers={
                !hasHome && sectionOn('offers') && style !== 'stories' && !needle ? (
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
                ) : null
              }
              offerList={!hasHome && sectionOn('offers') ? offers : []}
              loyalty={!hasHome && sectionOn('loyalty') && !needle ? loyaltyCard : null}
              best={best}
              storeKey={listKey && listKey + '.saved'}
            />
          </div>
        </>
      )}
      {sent && (
        <div className={'mv-sent-order ' + sent.status} role="status" aria-live="polite">
          <span className="mv-sent-number">
            <small>{ar ? 'طلب رقم' : 'Order'}</small>
            <b>#{sent.number}</b>
          </span>
          <span className="mv-sent-copy">
            <strong>{statusText[sent.status][lang]}</strong>
            <bdi>
              {formatPrice(sent.total, lang)}
              {sent.paid ? (ar ? ' · اتدفع' : ' · Paid') : ''}
              {sent.branchName ? ' · ' + sent.branchName : ''}
            </bdi>
            {sentOpen && checkFailed && (
              <small className="mv-sent-stale" role="alert">
                {ar ? 'مش قادرين نحدّث حالة الطلب' : 'Could not update the order'}
                {checkedAt
                  ? (ar ? '، آخر تحديث ' : ', last updated ') +
                    new Date(checkedAt).toLocaleTimeString(ar ? 'ar-EG' : 'en-GB', {
                      hour: 'numeric',
                      minute: '2-digit',
                    })
                  : ''}{' '}
                <button
                  type="button"
                  className="mv-sent-retry"
                  onClick={() => checkAgain((n) => n + 1)}
                >
                  {ar ? 'حاول تاني' : 'Try again'}
                </button>
              </small>
            )}
            {sent.paid && !sent.stamped && card && orders && (
              <button
                type="button"
                className="mv-sent-stamp"
                disabled={stamping}
                aria-busy={stamping}
                onClick={() => void addStamp()}
              >
                {ar ? 'ضيف ختم الطلب ده على كارتي' : 'Add this order’s stamp to my card'}
              </button>
            )}
            {stampNote && <small className="mv-sent-note">{stampNote}</small>}
          </span>
          {finalStatus(sent.status) && (
            <button
              type="button"
              className="mv-sent-close"
              aria-label={ar ? 'اقفل' : 'Close'}
              onClick={() => {
                if (orders) keepOrder(orders.code, null);
                setSent(null);
              }}
            >
              <MenuIcon name="close" size={18} />
            </button>
          )}
        </div>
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
              <b>{count}</b>
              <bdi>{formatPrice(total, lang)}</bdi>
            </span>
          </button>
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
            {steps ? (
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
      <dialog
        ref={listDialog}
        className="mv-dialog"
        aria-label={ar ? 'طلبك' : 'Your order'}
        onClick={(event) => {
          if (event.target === event.currentTarget) listDialog.current?.close();
        }}
      >
        <div className="mv-dialog-body">
          {lines.length > 0 && (
            <CustomerList
              lines={lines}
              items={items}
              lang={lang}
              change={setLines}
              send={orders?.send}
              branches={branches}
              branch={branch}
              chooseBranch={chooseBranch}
              onStale={onStale}
              onSent={(order) => {
                setSent(order);
                setLines([]);
              }}
              onConfirm={() =>
                onEvent?.({
                  kind: 'order',
                  lines: lines.map((line) => ({ id: line.item, count: line.count })),
                })
              }
              done={(clear) => {
                if (clear) setLines([]);
                listDialog.current?.close();
              }}
            />
          )}
          {closeButton(listDialog)}
        </div>
      </dialog>
    </article>
  );
}
