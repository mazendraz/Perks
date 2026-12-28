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
import type { ImageUrl } from './menu-bits.js';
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
}: {
  brand: MenuBrand;
  logoUrl: string | null;
  size: number;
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
  const lines = nameLines(brand.name);
  const arabic = isArabic(brand.name);
  const most = arabic ? size * 0.86 : size;
  const longest = Math.max(...lines.map((line) => Array.from(line).length));
  return (
    <span
      className={'mv-name' + (arabic ? ' arabic' : '')}
      style={{ fontSize: Math.max(15, Math.min(most, (most * 7) / Math.max(1, longest))) }}
    >
      {lines.map((line) => (
        <bdi key={line}>{line} </bdi>
      ))}
    </span>
  );
}
