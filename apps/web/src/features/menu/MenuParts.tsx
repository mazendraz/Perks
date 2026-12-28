import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type {
  MenuBrand,
  MenuItem,
  MenuLoyalty,
  MenuOffer,
} from '../../../../../packages/contracts/src/merchant-menu.js';
import { formatPrice, menuText, nameLines, stampsText } from '../merchant-menu-format.js';
import { MenuIcon, Ticket } from './menu-art.js';
import { pictured, Price, ProductImage, type ImageUrl } from './menu-bits.js';
import { readSurface } from './menu-image.js';

/* Pieces of the page shared by every template: offers, the loyalty card, the shop's mark. */

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const glide = (): ScrollBehavior => (reducedMotion() ? 'auto' : 'smooth');
export const isArabic = (text: string) => /[؀-ۿ]/.test(text);

/** The nearest ancestor that can scroll (the owner's phone preview), or null for the page. */
export function scroller(element: HTMLElement | null): HTMLElement | null {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}
/** The height of the screen the menu is read on: the phone, or the owner's preview frame. */
export function useScreenHeight(ref: RefObject<HTMLElement | null>) {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    // A thumbnail of the menu (the owner's template gallery) is its own small screen.
    const frame = ref.current?.closest<HTMLElement>('[data-screen]') ?? scroller(ref.current);
    const measure = () => setHeight(frame ? frame.clientHeight : window.innerHeight);
    measure();
    const observer = new ResizeObserver(measure);
    if (frame) observer.observe(frame);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  return height;
}
/** Which child of a sideways track is in the middle of it now. */
export function middleChild(track: HTMLElement | null) {
  if (!track) return 0;
  const box = track.getBoundingClientRect();
  const middle = box.left + box.width / 2;
  let best = 0;
  let gap = Infinity;
  Array.from(track.children).forEach((child, at) => {
    const rect = child.getBoundingClientRect();
    const distance = Math.abs(rect.left + rect.width / 2 - middle);
    if (distance < gap) [gap, best] = [distance, at];
  });
  return best;
}
export const showChild = (track: HTMLElement | null, at: number, inline: ScrollLogicalPosition) =>
  (track?.children[at] as HTMLElement | undefined)?.scrollIntoView({
    behavior: glide(),
    block: 'nearest',
    inline,
  });

/** Offers: sideways slides (or cards) that turn by themselves until touched. */
export function OfferCarousel({
  offers,
  autoplay,
  lang,
  imageUrl,
  items,
  open,
  cards,
}: {
  offers: MenuOffer[];
  autoplay: boolean;
  lang: Language;
  imageUrl: ImageUrl;
  items: Map<string, MenuItem>;
  open: (item: MenuItem) => void;
  /** Smaller cards with the next one showing, instead of full-width slides. */
  cards?: boolean;
}) {
  const ar = lang === 'ar';
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!autoplay || touched || offers.length < 2 || reducedMotion()) return;
    const timer = setInterval(
      () => showChild(track.current, (index + 1) % offers.length, 'start'),
      5000,
    );
    return () => clearInterval(timer);
  }, [autoplay, touched, offers.length, index]);
  if (!offers.length) return null;
  const stop = () => setTouched(true);
  return (
    <section
      className={'mv-offers' + (cards ? ' cards' : '')}
      aria-roledescription="carousel"
      aria-label={ar ? 'العروض' : 'Offers'}
    >
      <div
        ref={track}
        className="mv-offer-track"
        onScroll={() => setIndex(middleChild(track.current))}
        onPointerDown={stop}
        onTouchStart={stop}
        onWheel={stop}
        onKeyDown={stop}
        tabIndex={offers.length > 1 ? 0 : undefined}
      >
        {offers.map((offer, at) => {
          const title = menuText(offer.title, lang);
          const subtitle = menuText(offer.subtitle, lang);
          const target = offer.item ? items.get(offer.item) : undefined;
          const body = (
            <>
              <img src={imageUrl(offer.image)} alt={title} loading={at ? 'lazy' : 'eager'} />
              {(title || subtitle || offer.price != null) && (
                <figcaption>
                  {title && <strong dir="auto">{title}</strong>}
                  {subtitle && <span dir="auto">{subtitle}</span>}
                  {offer.price != null && (
                    <bdi className="mv-offer-price">{formatPrice(offer.price, lang)}</bdi>
                  )}
                </figcaption>
              )}
            </>
          );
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
              {target ? (
                <button type="button" className="mv-offer-open" onClick={() => open(target)}>
                  {body}
                </button>
              ) : (
                body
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
                showChild(track.current, at, 'start');
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
}

type Story = { key: string; offer?: MenuOffer; item?: MenuItem };
/**
 * Offers as stories: circles in a row, each opening on the whole screen. What is new on the menu
 * joins them. The customer turns them; nothing moves by itself.
 */
export function OfferStories({
  offers,
  fresh,
  lang,
  imageUrl,
  items,
  open,
}: {
  offers: MenuOffer[];
  /** Items marked "new". */
  fresh: MenuItem[];
  lang: Language;
  imageUrl: ImageUrl;
  items: Map<string, MenuItem>;
  open: (item: MenuItem) => void;
}) {
  const ar = lang === 'ar';
  const dialog = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState<number>();
  const start = useRef(0);
  const stories: Story[] = [
    ...offers.map((offer) => ({ key: offer.id, offer })),
    ...fresh.filter(pictured).map((item) => ({ key: item.id, item })),
  ];
  if (!stories.length) return null;
  const nameOf = ({ offer, item }: Story) =>
    (offer ? menuText(offer.title, lang) : item ? menuText(item.name, lang) : '') ||
    (ar ? 'عرض' : 'Offer');
  const story = at === undefined ? undefined : stories[Math.min(at, stories.length - 1)];
  const target = story?.item ?? (story?.offer?.item ? items.get(story.offer.item) : undefined);
  const turn = (by: number) => {
    const next = (at ?? 0) + by;
    if (next >= stories.length) dialog.current?.close();
    else setAt(Math.max(0, next));
  };
  return (
    <section className="mv-offer-stories" aria-label={ar ? 'العروض والجديد' : 'Offers and new'}>
      <ul>
        {stories.map((entry, index) => (
          <li key={entry.key}>
            <button
              type="button"
              onClick={() => {
                setAt(index);
                dialog.current?.showModal();
              }}
            >
              <span className="mv-story-ring">
                {entry.offer ? (
                  <img src={imageUrl(entry.offer.image, true)} alt="" loading="lazy" />
                ) : (
                  <ProductImage item={entry.item!} imageUrl={imageUrl} className="mv-frame round" />
                )}
              </span>
              <small dir="auto">{nameOf(entry)}</small>
            </button>
          </li>
        ))}
      </ul>
      <dialog
        ref={dialog}
        className="mv-dialog mv-story-viewer"
        aria-label={story ? nameOf(story) : undefined}
        onClose={() => setAt(undefined)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') turn(ar ? 1 : -1);
          if (event.key === 'ArrowRight') turn(ar ? -1 : 1);
        }}
      >
        {story && (
          <div
            className="mv-viewer"
            onPointerDown={(event) => (start.current = event.clientX)}
            onPointerUp={(event) => {
              const moved = event.clientX - start.current;
              if (Math.abs(moved) > 48) turn(moved < 0 !== ar ? 1 : -1);
            }}
          >
            <div className="mv-story-bars" aria-hidden="true">
              {stories.map((entry, index) => (
                <i key={entry.key} className={index <= at! ? 'full' : undefined} />
              ))}
            </div>
            <div className="mv-viewer-stage">
              {story.offer ? (
                <img src={imageUrl(story.offer.image)} alt="" />
              ) : (
                <ProductImage item={story.item!} imageUrl={imageUrl} large className="mv-frame" />
              )}
            </div>
            <button
              type="button"
              className="mv-viewer-prev"
              aria-label={ar ? 'اللي قبله' : 'Previous'}
              disabled={!at}
              onClick={() => turn(-1)}
            />
            <button
              type="button"
              className="mv-viewer-next"
              aria-label={ar ? 'اللي بعده' : 'Next'}
              onClick={() => turn(1)}
            />
            <div className="mv-viewer-copy" aria-live="polite">
              <h3 dir="auto">{nameOf(story)}</h3>
              {story.offer && menuText(story.offer.subtitle, lang) && (
                <p dir="auto">{menuText(story.offer.subtitle, lang)}</p>
              )}
              {story.offer?.price != null ? (
                <span className="mv-price">
                  <bdi>{formatPrice(story.offer.price, lang)}</bdi>
                </span>
              ) : (
                story.item && <Price item={story.item} lang={lang} />
              )}
              {target && (
                <button
                  type="button"
                  className="mv-main-button"
                  onClick={() => {
                    dialog.current?.close();
                    open(target);
                  }}
                >
                  {ar ? 'شوف الصنف' : 'See the item'}
                </button>
              )}
            </div>
            <button
              type="button"
              className="mv-close"
              aria-label={ar ? 'اقفل' : 'Close'}
              onClick={() => dialog.current?.close()}
            >
              <MenuIcon name="close" size={20} />
            </button>
          </div>
        )}
      </dialog>
    </section>
  );
}

/** "Can't decide?": one available item at a time, with two answers. */
export function Suggest({
  items,
  lang,
  imageUrl,
  open,
}: {
  items: MenuItem[];
  lang: Language;
  imageUrl: ImageUrl;
  open: (item: MenuItem) => void;
}) {
  const ar = lang === 'ar';
  const dialog = useRef<HTMLDialogElement>(null);
  const [queue, setQueue] = useState<string[]>([]);
  const pool = items.filter((item) => item.available);
  const item = pool.find((entry) => entry.id === queue[0]);
  // Every item comes once before any comes again.
  const shuffled = () => {
    const ids = pool.map((entry) => entry.id);
    for (let n = ids.length - 1; n > 0; n--) {
      const other = Math.floor(Math.random() * (n + 1));
      [ids[n], ids[other]] = [ids[other]!, ids[n]!];
    }
    return ids;
  };
  if (pool.length < 3) return null;
  const description = item && menuText(item.description, lang);
  return (
    <div className="mv-suggest">
      <button
        type="button"
        className="mv-suggest-button"
        onClick={() => {
          setQueue(shuffled());
          dialog.current?.showModal();
        }}
      >
        <MenuIcon name="dice" size={20} />
        {ar ? 'محتار؟ اختارلي' : 'Can’t decide? Pick for me'}
      </button>
      <dialog
        ref={dialog}
        className="mv-dialog"
        aria-label={ar ? 'اختيارنا ليك' : 'Our pick for you'}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div className="mv-dialog-body">
          {item && (
            <div className="mv-suggest-item" key={item.id}>
              {pictured(item) && (
                <ProductImage item={item} imageUrl={imageUrl} large className="mv-detail-art" />
              )}
              <div className="mv-dialog-copy" aria-live="polite">
                <h3 dir="auto">{menuText(item.name, lang)}</h3>
                {description && <p dir="auto">{description}</p>}
                <Price item={item} lang={lang} />
                <div className="mv-suggest-answers">
                  <button
                    type="button"
                    className="mv-outline-button"
                    onClick={() => setQueue(queue.length > 1 ? queue.slice(1) : shuffled())}
                  >
                    {ar ? 'غيره' : 'Another'}
                  </button>
                  <button
                    type="button"
                    className="mv-main-button"
                    onClick={() => {
                      dialog.current?.close();
                      open(item);
                    }}
                  >
                    {ar ? 'عاجبني' : 'I like it'}
                  </button>
                </div>
              </div>
            </div>
          )}
          <button
            type="button"
            className="mv-close"
            aria-label={ar ? 'اقفل' : 'Close'}
            onClick={() => dialog.current?.close()}
          >
            <MenuIcon name="close" size={20} />
          </button>
        </div>
      </dialog>
    </div>
  );
}

/** The customer's own card in this shop, when this phone has one. */
export type MenuCard = { id: string; left: number; ready: boolean };

/** The reward waiting in this shop: an invitation, the stamps left, or a gift that is ready. */
export function Loyalty({
  loyalty,
  card,
  lang,
  href,
  plain,
}: {
  loyalty: MenuLoyalty;
  card?: MenuCard;
  lang: Language;
  /** Where it leads on the live menu; the owner's preview only shows it. */
  href?: string;
  /** A thin line instead of a ticket, for the printed-menu style. */
  plain?: boolean;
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
  const Tag = href ? 'a' : 'div';
  return (
    <div className="mv-loyalty-row">
      <Tag className={'mv-loyalty' + (plain ? ' plain' : '')} {...(href && { href })}>
        {!plain && <Ticket />}
        {card && !card.ready && card.left <= 4 && !plain ? (
          <span className="mv-stamps" aria-hidden="true">
            {Array.from({ length: card.left }, (_, at) => (
              <i key={at} />
            ))}
          </span>
        ) : (
          <MenuIcon name="gift" size={24} />
        )}
        <span className="mv-loyalty-text">{text}</span>
      </Tag>
    </div>
  );
}

/**
 * The shop's logo, or its name set in up to two lines. Each line keeps its own direction. A logo
 * on its own solid background becomes one tile of that color; any other gets a light plate.
 */
export function ShopMark({
  brand,
  logoUrl,
  size,
  line,
}: {
  brand: MenuBrand;
  logoUrl: string | null;
  size: number;
  /** One line when the name is short enough: the bar over the items stays slim. */
  line?: boolean;
}) {
  const [shape, setShape] = useState<{ square: boolean; surface: string | null }>();
  if (logoUrl)
    return (
      <img
        className={
          'mv-logo' + (shape?.square ? ' square' : '') + (shape?.surface ? ' on-surface' : '')
        }
        src={logoUrl}
        alt={brand.name}
        style={
          {
            '--logo': size * 1.6 + 'px',
            ...(shape?.surface && { '--logo-surface': shape.surface }),
          } as CSSProperties
        }
        onLoad={({ currentTarget: image }) => {
          const ratio = image.naturalWidth / Math.max(1, image.naturalHeight);
          setShape({ square: ratio > 0.8 && ratio < 1.25, surface: readSurface(image) });
        }}
      />
    );
  const lines =
    line && Array.from(brand.name.trim()).length <= 16
      ? [brand.name.trim()]
      : nameLines(brand.name);
  const arabic = isArabic(brand.name);
  const most = arabic ? size * 0.86 : size;
  const longest = Math.max(...lines.map((line) => Array.from(line).length));
  return (
    <span
      className={'mv-name' + (arabic ? ' arabic' : '')}
      style={{
        fontSize: Math.max(
          15,
          Math.min(most, (most * (lines.length > 1 ? 7 : 11)) / Math.max(1, longest)),
        ),
      }}
    >
      {lines.map((line) => (
        <bdi key={line}>{line} </bdi>
      ))}
    </span>
  );
}
