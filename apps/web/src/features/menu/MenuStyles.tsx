import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type {
  MenuItem,
  MenuOffer,
  MerchantMenu,
} from '../../../../../packages/contracts/src/merchant-menu.js';
import { formatPrice, linePrice, menuText } from '../merchant-menu-format.js';
import { tagNames } from './CustomerList.js';
import { hasChoices, Marks, Picture, pictured, Price, type ImageUrl } from './menu-bits.js';
import { Blob, MenuIcon, Spark, type MenuIconName } from './menu-art.js';
import type { MenuStyle } from './menu-theme.js';
import './menu-styles.css';

/*
 * The seven styles that each lay the menu out their own way: Carousel, Sections (accordion),
 * Build Your Drink, Stories, Sidebar, Explore and Swipe & Pick. The page around them (shop name,
 * search, offers, loyalty card, the open item and "My list") is MenuView's, shared by all.
 */

type Category = MerchantMenu['categories'][number];
type BodyProps = {
  /** Already narrowed by the search. */
  categories: Category[];
  offers: MenuOffer[];
  lang: Language;
  imageUrl: ImageUrl;
  open: (item: MenuItem) => void;
  /** Straight into "My list", or open first when there is something to choose. */
  quick: (item: MenuItem) => void;
  /** An item is open over the menu: Stories wait. */
  paused: boolean;
  searching: boolean;
  query: string;
  setQuery: (query: string) => void;
  /** The menu's own name, when it says more than the shop name. */
  title: string;
  openList: () => void;
  listCount: number;
};

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const glide = (): ScrollBehavior => (reducedMotion() ? 'auto' : 'smooth');

/** The nearest ancestor that can scroll (the owner's phone preview), or null for the page. */
function scroller(element: HTMLElement | null): HTMLElement | null {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}
/** The height of the screen the menu is read on: the phone, or the owner's preview frame. */
function useScreenHeight(ref: RefObject<HTMLElement | null>) {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const frame = scroller(ref.current);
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
function middleChild(track: HTMLElement | null) {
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
const showChild = (track: HTMLElement | null, at: number, inline: ScrollLogicalPosition) =>
  (track?.children[at] as HTMLElement | undefined)?.scrollIntoView({
    behavior: glide(),
    block: 'nearest',
    inline,
  });

/** A section's icon, guessed from its name in either language; a star when nothing fits. */
const iconWords: [MenuIconName, RegExp][] = [
  ['cold', /iced|\bice\b|cold|frapp|smoothie|shake|ساقع|بارد|ايس|آيس|فراب|سموذي|شيك/i],
  ['leaf', /tea|matcha|herb|شاي|ماتشا|أعشاب|اعشاب|ينسون/i],
  ['fruit', /juice|fruit|fresh|lemonade|عصير|فواكه|فاكهة|فريش|ليمون/i],
  ['hot', /hot|coffee|espresso|latte|سخن|ساخن|قهوة|قهوه|اسبريسو|إسبريسو|مشروبات/i],
  ['bakery', /bake|bread|pastr|croissant|مخبوز|معجنات|كرواسون|عيش|فطاير|فطير/i],
  ['dessert', /dessert|sweet|cake|cookie|حلو|كيك|تورت|كوكيز/i],
  ['food', /food|meal|sandwich|burger|breakfast|pizza|أكل|اكل|ساندو|برجر|فطار|فطور|وجبات|بيتزا/i],
];
export const categoryIcon = (category: Category): MenuIconName =>
  iconWords.find(([, words]) => words.test(category.name.en + ' ' + category.name.ar))?.[0] ??
  'star';

const countText = (count: number, lang: Language) =>
  lang === 'ar'
    ? count === 1
      ? 'صنف واحد'
      : count === 2
        ? 'صنفين'
        : count <= 10
          ? `${count} أصناف`
          : `${count} صنف`
    : `${count} item${count === 1 ? '' : 's'}`;

/** Where a picture would be, for an item without one: its first letter, large. */
const Initial = ({ name }: { name: string }) => (
  <span className="mv-initial" aria-hidden="true">
    {Array.from(name.trim())[0] ?? '•'}
  </span>
);
const Art = ({ item, lang, imageUrl }: { item: MenuItem; lang: Language; imageUrl: ImageUrl }) =>
  pictured(item) ? (
    <Picture item={item} imageUrl={imageUrl} />
  ) : (
    <Initial name={menuText(item.name, lang)} />
  );

const Empty = ({ lang, searching }: { lang: Language; searching: boolean }) => (
  <p className="mv-empty" role="status">
    {searching
      ? lang === 'ar'
        ? 'مفيش أصناف بالاسم ده.'
        : 'No matching items.'
      : lang === 'ar'
        ? 'لسه مفيش أصناف.'
        : 'No items yet.'}
  </p>
);

function AddButton({
  item,
  lang,
  quick,
  className = 'mv-plus',
}: {
  item: MenuItem;
  lang: Language;
  quick: (item: MenuItem) => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={className}
      aria-label={
        (lang === 'ar' ? 'ضيف لقايمتي: ' : 'Add to my list: ') + menuText(item.name, lang)
      }
      onClick={() => quick(item)}
    >
      <MenuIcon name="plus" size={20} />
    </button>
  );
}

function Chips({
  options,
  current,
  pick,
  label,
}: {
  options: { id: string; name: string }[];
  current: string;
  pick: (id: string) => void;
  label: string;
}) {
  return (
    <div className="mv-chips" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === current}
          onClick={() => pick(option.id)}
        >
          <bdi>{option.name}</bdi>
        </button>
      ))}
    </div>
  );
}

function Count({
  lang,
  name,
  count,
  change,
}: {
  lang: Language;
  name: string;
  count: number;
  change: (count: number) => void;
}) {
  const ar = lang === 'ar';
  return (
    <span className="mv-stepper" role="group" aria-label={(ar ? 'عدد ' : 'Quantity of ') + name}>
      <button
        type="button"
        aria-label={ar ? 'قلّل واحد' : 'One less'}
        disabled={count <= 1}
        onClick={() => change(count - 1)}
      >
        <MenuIcon name="minus" size={18} />
      </button>
      <b aria-live="polite">{count}</b>
      <button
        type="button"
        aria-label={ar ? 'زوّد واحد' : 'One more'}
        disabled={count >= 99}
        onClick={() => change(count + 1)}
      >
        <MenuIcon name="plus" size={18} />
      </button>
    </span>
  );
}

/* ---- 🟣 Carousel: swipe sideways, the item in the middle grows ---- */
function CarouselBody({ categories, lang, imageUrl, open, quick, searching }: BodyProps) {
  const ar = lang === 'ar';
  const [picked, setPicked] = useState('');
  const category = categories.find((entry) => entry.id === picked) ?? categories[0];
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const items = category?.items ?? [];
  const item = items[Math.min(index, items.length - 1)];
  useEffect(() => {
    setIndex(0);
    if (track.current) track.current.scrollLeft = 0;
  }, [category?.id]);
  if (!category || !item) return <Empty lang={lang} searching={searching} />;
  const name = menuText(item.name, lang);
  const description = menuText(item.description, lang);
  return (
    <div className="mv-carousel">
      {categories.length > 1 && (
        <Chips
          label={ar ? 'أقسام المنيو' : 'Menu sections'}
          options={categories.map((entry) => ({ id: entry.id, name: menuText(entry.name, lang) }))}
          current={category.id}
          pick={setPicked}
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
              'mv-spin-item' +
              (at === index ? ' on' : '') +
              (entry.available ? '' : ' unavailable') +
              (entry.cutout ? ' cut' : entry.image ? ' photo' : '')
            }
            aria-label={menuText(entry.name, lang)}
            aria-current={at === index || undefined}
            onClick={() => (at === index ? open(entry) : showChild(track.current, at, 'center'))}
          >
            <span className="mv-podium" aria-hidden="true" />
            <span className="mv-spin-art">
              <Art item={entry} lang={lang} imageUrl={imageUrl} />
            </span>
          </button>
        ))}
      </div>
      {items.length > 1 && items.length <= 12 && (
        <div className="mv-dots">
          {items.map((entry, at) => (
            <button
              key={entry.id}
              type="button"
              aria-label={(ar ? 'اعرض ' : 'Show ') + menuText(entry.name, lang)}
              aria-current={at === index || undefined}
              onClick={() => showChild(track.current, at, 'center')}
            />
          ))}
        </div>
      )}
      <div className={'mv-spin-copy' + (item.available ? '' : ' unavailable')}>
        <h2 dir="auto">{name}</h2>
        <span className="mv-pill">
          <Price item={item} lang={lang} />
        </span>
        <Marks item={item} lang={lang} />
        {description && <p dir="auto">{description}</p>}
        {item.available && (
          <button type="button" className="mv-main-button" onClick={() => quick(item)}>
            <span>
              {hasChoices(item)
                ? ar
                  ? 'اختار وضيف'
                  : 'Customize'
                : ar
                  ? 'ضيف لقايمتي'
                  : 'Add to my list'}
            </span>
            <MenuIcon name="plus" size={22} />
          </button>
        )}
      </div>
    </div>
  );
}

/* ---- 🩷 Sections: each section opens up on its items ---- */
function Row({
  item,
  lang,
  imageUrl,
  open,
  quick,
}: {
  item: MenuItem;
  lang: Language;
  imageUrl: ImageUrl;
  open: (item: MenuItem) => void;
  quick: (item: MenuItem) => void;
}) {
  return (
    <li className={'mv-row' + (item.available ? '' : ' unavailable')}>
      <button type="button" className="mv-row-open" onClick={() => open(item)}>
        <span className="mv-row-art">
          <Art item={item} lang={lang} imageUrl={imageUrl} />
        </span>
        <span className="mv-row-copy">
          <strong dir="auto">{menuText(item.name, lang)}</strong>
          <Price item={item} lang={lang} />
          <Marks item={item} lang={lang} />
        </span>
      </button>
      {item.available && <AddButton item={item} lang={lang} quick={quick} />}
    </li>
  );
}

function AccordionBody({ categories, lang, imageUrl, open, quick, searching, title }: BodyProps) {
  const ar = lang === 'ar';
  const prefix = useId();
  const [opened, setOpened] = useState<string[]>(() => categories.slice(0, 1).map((c) => c.id));
  return (
    <div className="mv-folds">
      <h2 className="mv-big-title">
        <bdi>{title || (ar ? 'المنيو بتاعتنا' : 'Our menu')}</bdi>
        <Spark />
      </h2>
      {!categories.length && <Empty lang={lang} searching={searching} />}
      {categories.map((category, at) => {
        const isOpen = searching || opened.includes(category.id);
        const cover = category.items.find(pictured);
        const panel = `${prefix}-${category.id}`;
        return (
          <section
            key={category.id}
            className={'mv-fold pastel-' + ((at % 4) + 1) + (isOpen ? ' open' : '')}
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
                <span className="mv-fold-chevron">
                  <MenuIcon name="chevron" size={22} />
                </span>
                <span className="mv-fold-name">
                  <strong dir="auto">{menuText(category.name, lang)}</strong>
                  <small>{countText(category.items.length, lang)}</small>
                </span>
                {cover && (
                  <span className="mv-fold-art">
                    <Picture item={cover} imageUrl={imageUrl} />
                  </span>
                )}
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
                      open={open}
                      quick={quick}
                    />
                  ))}
                </ul>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}

/* ---- 🟡 Build Your Drink: pick an item, then its size and extras step by step ---- */
function BuildBody({ categories, lang, imageUrl, open, searching, title }: BodyProps) {
  const ar = lang === 'ar';
  return (
    <div className="mv-builder">
      <div className="mv-build-intro">
        <h2 className="mv-big-title">
          <bdi>{title || (ar ? 'ركّب مشروبك' : 'Build your drink')}</bdi>
          <Spark />
        </h2>
        <p>
          {ar
            ? 'اختار صنف، وظبّط الحجم والإضافات خطوة بخطوة.'
            : 'Pick an item, then set its size and extras step by step.'}
        </p>
      </div>
      {!categories.length && <Empty lang={lang} searching={searching} />}
      {categories.map((category) => (
        <section key={category.id} className="mv-build-section">
          <h3 dir="auto">{menuText(category.name, lang)}</h3>
          <ul className="mv-tiles">
            {category.items.map((item, at) => (
              <li
                key={item.id}
                className={
                  'mv-tile pastel-' + ((at % 4) + 1) + (item.available ? '' : ' unavailable')
                }
              >
                <button type="button" onClick={() => open(item)}>
                  <span className="mv-tile-art">
                    <Art item={item} lang={lang} imageUrl={imageUrl} />
                  </span>
                  <strong dir="auto">{menuText(item.name, lang)}</strong>
                  <Price item={item} lang={lang} />
                  <span className="mv-tile-go">
                    {!item.available
                      ? ar
                        ? 'خلص دلوقتي'
                        : 'Sold out'
                      : hasChoices(item)
                        ? ar
                          ? 'ظبّطه'
                          : 'Customize'
                        : ar
                          ? 'اطلبه'
                          : 'Choose'}
                    <span className="mv-flip">
                      <MenuIcon name="arrow" size={16} />
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

type Step = 'size' | 'extras' | 'done';
/** The open item in Build Your Drink: size, then extras, then how many, one screen each. */
export function BuildSteps({
  item,
  lang,
  imageUrl,
  add,
}: {
  item: MenuItem;
  lang: Language;
  imageUrl: ImageUrl;
  add: (line: { item: string; size: number; extras: number[]; count: number }) => void;
}) {
  const ar = lang === 'ar';
  const steps: Step[] = [
    ...(item.sizes?.length ? (['size'] as const) : []),
    ...(item.extras?.length ? (['extras'] as const) : []),
    'done',
  ];
  const [step, setStep] = useState(0);
  const [size, setSize] = useState(0);
  const [extras, setExtras] = useState<number[]>([]);
  const [count, setCount] = useState(1);
  const labels: Record<Step, string> = {
    size: ar ? 'الحجم' : 'Size',
    extras: ar ? 'الإضافات' : 'Extras',
    done: ar ? 'التأكيد' : 'Review',
  };
  const current = steps[step]!;
  const next = steps[step + 1];
  const name = menuText(item.name, lang);
  const description = menuText(item.description, lang);
  const total = linePrice(item, { size, extras }) * count;
  return (
    <div className="mv-build">
      {step > 0 && (
        <button
          type="button"
          className="mv-back"
          aria-label={ar ? 'الخطوة اللي فاتت' : 'Previous step'}
          onClick={() => setStep(step - 1)}
        >
          <span className="mv-flip">
            <MenuIcon name="back" size={20} />
          </span>
        </button>
      )}
      {steps.length > 1 && (
        <ol className="mv-steps" aria-label={ar ? 'الخطوات' : 'Steps'}>
          {steps.map((entry, at) => (
            <li
              key={entry}
              className={at < step ? 'done' : at === step ? 'now' : undefined}
              aria-current={at === step ? 'step' : undefined}
            >
              <span>{at < step ? <MenuIcon name="check" size={16} /> : at + 1}</span>
              <small>{labels[entry]}</small>
            </li>
          ))}
        </ol>
      )}
      {pictured(item) && (
        <div className="mv-build-art">
          <Blob at={2} />
          <Picture item={item} imageUrl={imageUrl} large />
        </div>
      )}
      <h3 dir="auto">{name}</h3>
      <span className="mv-pill">
        <bdi>{formatPrice(total, lang)}</bdi>
      </span>
      {step === 0 && description && <p dir="auto">{description}</p>}
      {current === 'size' && (
        <fieldset className="mv-pick">
          <legend>{ar ? 'اختار الحجم' : 'Choose a size'}</legend>
          <div className="mv-pick-grid">
            {item.sizes!.map((entry, at) => (
              <label key={at} className="mv-pick-tile">
                <input
                  type="radio"
                  name={'build-size-' + item.id}
                  checked={size === at}
                  onChange={() => setSize(at)}
                />
                <span
                  className="mv-cup"
                  style={
                    {
                      '--grow': String(0.72 + (0.42 * at) / Math.max(1, item.sizes!.length - 1)),
                    } as CSSProperties
                  }
                >
                  <MenuIcon name="cold" size={30} />
                </span>
                <strong dir="auto">{menuText(entry.name, lang)}</strong>
                <bdi>{formatPrice(entry.price, lang)}</bdi>
                <i className="mv-tick">
                  <MenuIcon name="check" size={14} />
                </i>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {current === 'extras' && (
        <fieldset className="mv-pick">
          <legend>{ar ? 'تحب تزوّد حاجة؟' : 'Anything extra?'}</legend>
          <div className="mv-pick-grid extras">
            {item.extras!.map((entry, at) => (
              <label key={at} className="mv-pick-tile">
                <input
                  type="checkbox"
                  checked={extras.includes(at)}
                  onChange={() =>
                    setExtras(
                      extras.includes(at)
                        ? extras.filter((value) => value !== at)
                        : [...extras, at].sort((a, b) => a - b),
                    )
                  }
                />
                <strong dir="auto">{menuText(entry.name, lang)}</strong>
                <bdi>+ {formatPrice(entry.price, lang)}</bdi>
                <i className="mv-tick">
                  <MenuIcon name="check" size={14} />
                </i>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {current === 'done' && (
        <div className="mv-review">
          {(!!item.sizes?.length || extras.length > 0) && (
            <dl>
              {!!item.sizes?.length && (
                <div>
                  <dt>{labels.size}</dt>
                  <dd dir="auto">{menuText(item.sizes[size]!.name, lang)}</dd>
                </div>
              )}
              {extras.length > 0 && (
                <div>
                  <dt>{labels.extras}</dt>
                  <dd dir="auto">
                    {extras
                      .map((at) => menuText(item.extras![at]!.name, lang))
                      .join(ar ? '، ' : ', ')}
                  </dd>
                </div>
              )}
            </dl>
          )}
          {item.available && (
            <div className="mv-review-count">
              <span>{ar ? 'العدد' : 'How many'}</span>
              <Count lang={lang} name={name} count={count} change={setCount} />
            </div>
          )}
        </div>
      )}
      {item.available ? (
        <div className="mv-add">
          <button
            type="button"
            className="mv-main-button"
            onClick={() => (next ? setStep(step + 1) : add({ item: item.id, size, extras, count }))}
          >
            <span>
              {next
                ? (ar ? 'التالي · ' : 'Next · ') + labels[next]
                : ar
                  ? 'ضيف لقايمتي'
                  : 'Add to my list'}
            </span>
            {next ? (
              <span className="mv-flip">
                <MenuIcon name="arrow" size={22} />
              </span>
            ) : (
              <bdi>{formatPrice(total, lang)}</bdi>
            )}
          </button>
        </div>
      ) : (
        <p className="mv-sold">
          {ar ? 'الصنف ده خلص دلوقتي.' : 'This item is sold out right now.'}
        </p>
      )}
    </div>
  );
}

/* ---- ⚫ Stories: one item per screen, tap through like a story ---- */
type Slide = { key: string; group: number; item?: MenuItem; offer?: MenuOffer };

function StoriesBody({
  categories,
  offers,
  lang,
  imageUrl,
  open,
  quick,
  paused,
  searching,
  listCount,
}: BodyProps) {
  const ar = lang === 'ar';
  const root = useRef<HTMLDivElement>(null);
  const index = useRef<HTMLDialogElement>(null);
  const height = useScreenHeight(root);
  const slides: Slide[] = [
    ...(searching ? [] : offers.map((offer) => ({ key: offer.id, group: -1, offer }))),
    ...categories.flatMap((category, group) =>
      category.items.map((item) => ({ key: item.id, group, item })),
    ),
  ];
  const signature = slides.map((slide) => slide.key).join();
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const pressed = useRef(0);
  useEffect(() => setAt(0), [signature]);
  const slide = slides[Math.min(at, slides.length - 1)];
  if (!slide) return <Empty lang={lang} searching={searching} />;
  const current = slides.indexOf(slide);
  const group = slides.filter((entry) => entry.group === slide.group);
  const place = group.indexOf(slide);
  const go = (to: number) => setAt(Math.max(0, Math.min(slides.length - 1, to)));
  // A long press pauses; letting go after one is not also a tap.
  const tap = (event: { detail: number }, to: number) => {
    if (event.detail > 0 && Date.now() - pressed.current > 450) return;
    go(to);
  };
  const { item, offer } = slide;
  const groupName =
    slide.group < 0 ? (ar ? 'العروض' : 'Offers') : menuText(categories[slide.group]!.name, lang);
  const name = item ? menuText(item.name, lang) : offer ? menuText(offer.title, lang) : '';
  // A photo with its own background, or an offer: sharp in a frame, over a blur of itself.
  const photo = offer?.image ?? (item?.image && !item.cutout ? item.image : undefined);
  const marks = item
    ? item.available
      ? (item.tags ?? []).map((tag) => tagNames[tag][lang])
      : [ar ? 'خلص دلوقتي' : 'Sold out']
    : [];
  return (
    <div
      ref={root}
      className={'mv-story' + (listCount ? ' with-list' : '')}
      style={
        height
          ? ({
              height: Math.max(520, height),
              '--h': Math.max(520, height) + 'px',
            } as CSSProperties)
          : undefined
      }
      onPointerDown={() => {
        pressed.current = Date.now();
        setHeld(true);
      }}
      onPointerUp={() => setHeld(false)}
      onPointerCancel={() => setHeld(false)}
      onPointerLeave={() => setHeld(false)}
    >
      <div className="mv-story-bg" key={slide.key}>
        {photo ? (
          <>
            <img className="mv-story-blur" src={imageUrl(photo, true)} alt="" />
            <span className={'mv-story-card' + (offer ? ' wide' : '')}>
              <img className="mv-photo" src={imageUrl(photo)} alt="" />
            </span>
          </>
        ) : (
          <>
            {item?.cutout && <Blob at={current} />}
            {item?.cutout ? (
              <span className="mv-story-product">
                <Picture item={item} imageUrl={imageUrl} large />
              </span>
            ) : (
              <Initial name={name} />
            )}
          </>
        )}
      </div>
      <div className="mv-story-bars" aria-hidden="true">
        {group.map((entry, n) => (
          <i key={entry.key} className={n < place ? 'full' : undefined}>
            {n === place && (
              <b
                key={slide.key}
                style={{ animationPlayState: paused || held || browsing ? 'paused' : 'running' }}
                onAnimationEnd={() => current < slides.length - 1 && go(current + 1)}
              />
            )}
          </i>
        ))}
      </div>
      <p className="mv-story-group">
        <bdi>{groupName}</bdi> · {place + 1}/{group.length}
      </p>
      <button
        type="button"
        className="mv-story-prev"
        aria-label={ar ? 'اللي قبله' : 'Previous'}
        disabled={current === 0}
        onClick={(event) => tap(event, current - 1)}
      />
      <button
        type="button"
        className="mv-story-next"
        aria-label={ar ? 'اللي بعده' : 'Next'}
        disabled={current === slides.length - 1}
        onClick={(event) => tap(event, current + 1)}
      />
      <div className="mv-story-copy" aria-live="polite">
        {item ? (
          <button type="button" className="mv-story-name" onClick={() => open(item)}>
            <strong dir="auto">{name}</strong>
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
          {item?.available && (
            <button type="button" className="mv-story-add" onClick={() => quick(item)}>
              <span>{ar ? 'ضيف لقايمتي' : 'Add to my list'}</span>
              <MenuIcon name="plus" size={22} />
            </button>
          )}
          <button
            type="button"
            className="mv-story-all"
            aria-label={ar ? 'كل الأصناف' : 'All items'}
            onClick={() => {
              setBrowsing(true);
              index.current?.showModal();
            }}
          >
            <MenuIcon name="grid" size={24} />
          </button>
        </div>
      </div>
      <dialog
        ref={index}
        className="mv-dialog mv-story-index"
        aria-label={ar ? 'كل الأصناف' : 'All items'}
        onClose={() => setBrowsing(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) index.current?.close();
        }}
      >
        <div className="mv-dialog-body">
          <h3>{ar ? 'كل الأصناف' : 'All items'}</h3>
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
                      <span className="mv-row-art">
                        <Art item={entry} lang={lang} imageUrl={imageUrl} />
                      </span>
                      <small dir="auto">{menuText(entry.name, lang)}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <button
            type="button"
            className="mv-close"
            aria-label={ar ? 'اقفل' : 'Close'}
            onClick={() => index.current?.close()}
          >
            <MenuIcon name="close" size={20} />
          </button>
        </div>
      </dialog>
    </div>
  );
}
/* ---- 🔵 Sidebar: the sections stay at the side, their items change ---- */
function SidebarBody({ categories, lang, imageUrl, open, quick, searching }: BodyProps) {
  const ar = lang === 'ar';
  const root = useRef<HTMLDivElement>(null);
  const height = useScreenHeight(root);
  const [picked, setPicked] = useState('');
  const current = categories.find((entry) => entry.id === picked) ?? categories[0];
  const shown = searching ? categories : current ? [current] : [];
  const pick = (id: string) => {
    setPicked(id);
    // A new section starts at its top, not where the last one was scrolled to.
    const element = root.current;
    if (!element) return;
    const top = scroller(element)?.getBoundingClientRect().top ?? 0;
    if (element.getBoundingClientRect().top < top - 1)
      element.scrollIntoView({ block: 'start', behavior: glide() });
  };
  return (
    <div
      ref={root}
      className="mv-side"
      style={height ? { minHeight: Math.max(420, height - 80) } : undefined}
    >
      <nav className="mv-rail" aria-label={ar ? 'أقسام المنيو' : 'Menu sections'}>
        <div className="mv-rail-list">
          {categories.map((category) => (
            <button
              key={category.id}
              type="button"
              aria-pressed={!searching && category.id === current?.id}
              onClick={() => pick(category.id)}
            >
              <span className="mv-rail-icon">
                <MenuIcon name={categoryIcon(category)} size={28} />
              </span>
              <span className="mv-rail-name" dir="auto">
                {menuText(category.name, lang)}
              </span>
            </button>
          ))}
        </div>
      </nav>
      <div className="mv-side-main">
        {!shown.length && <Empty lang={lang} searching={searching} />}
        {shown.map((category) => (
          <section key={category.id}>
            <h2 dir="auto">{menuText(category.name, lang)}</h2>
            <ul className="mv-cards">
              {category.items.map((item, at) => (
                <li
                  key={item.id}
                  className={
                    'mv-card pastel-' + ((at % 4) + 1) + (item.available ? '' : ' unavailable')
                  }
                >
                  <button type="button" className="mv-card-open" onClick={() => open(item)}>
                    <span className="mv-card-art">
                      <Art item={item} lang={lang} imageUrl={imageUrl} />
                    </span>
                    <span className="mv-card-copy">
                      <strong dir="auto">{menuText(item.name, lang)}</strong>
                      <Price item={item} lang={lang} />
                      <Marks item={item} lang={lang} />
                    </span>
                  </button>
                  {item.available && (
                    <AddButton item={item} lang={lang} quick={quick} className="mv-plus solid" />
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/* ---- 🟢 Explore: a row of photos per section, each moving on its own ---- */
function Shelf({
  category,
  lang,
  imageUrl,
  open,
  quick,
}: {
  category: Category;
  lang: Language;
  imageUrl: ImageUrl;
  open: (item: MenuItem) => void;
  quick: (item: MenuItem) => void;
}) {
  const ar = lang === 'ar';
  const track = useRef<HTMLUListElement>(null);
  const [index, setIndex] = useState(0);
  const { items } = category;
  const name = menuText(category.name, lang);
  return (
    <section className="mv-shelf">
      <div className="mv-shelf-head">
        <h3 dir="auto">{name}</h3>
        {items.length > 1 && (
          <button
            type="button"
            className="mv-shelf-next"
            aria-label={(ar ? 'اللي بعده في ' : 'Next in ') + name}
            onClick={() => showChild(track.current, (index + 1) % items.length, 'start')}
          >
            <span className="mv-flip">
              <MenuIcon name="arrow" size={22} />
            </span>
          </button>
        )}
      </div>
      <ul
        ref={track}
        className={'mv-shelf-track' + (items.length === 1 ? ' single' : '')}
        onScroll={() => setIndex(middleChild(track.current))}
      >
        {items.map((item, at) => (
          <li key={item.id} className={'mv-shot' + (item.available ? '' : ' unavailable')}>
            <button type="button" className="mv-shot-open" onClick={() => open(item)}>
              <span
                className={'mv-shot-art pastel-' + ((at % 4) + 1) + (item.cutout ? ' cut' : '')}
              >
                <Art item={item} lang={lang} imageUrl={imageUrl} />
              </span>
              <span className="mv-shot-bar">
                <strong dir="auto">{menuText(item.name, lang)}</strong>
                <Price item={item} lang={lang} />
              </span>
            </button>
            {item.available && (
              <AddButton item={item} lang={lang} quick={quick} className="mv-plus light" />
            )}
          </li>
        ))}
      </ul>
      {items.length > 1 && items.length <= 8 && (
        <div className="mv-dots">
          {items.map((item, at) => (
            <button
              key={item.id}
              type="button"
              aria-label={(ar ? 'اعرض ' : 'Show ') + menuText(item.name, lang)}
              aria-current={at === index || undefined}
              onClick={() => showChild(track.current, at, 'start')}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function ExploreBody({
  categories,
  lang,
  imageUrl,
  open,
  quick,
  query,
  setQuery,
  searching,
  title,
}: BodyProps) {
  const ar = lang === 'ar';
  return (
    <div className="mv-explore">
      <h2 className="mv-big-title">
        <bdi>{title || (ar ? 'اكتشف' : 'Explore')}</bdi>
      </h2>
      <label className="mv-find">
        <MenuIcon name="search" size={22} />
        <span className="sr-only">{ar ? 'ابحث في المنيو' : 'Search the menu'}</span>
        <input
          type="search"
          value={query}
          placeholder={ar ? 'دوّر على مشروب أو أكلة…' : 'Search drinks, food…'}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {!categories.length && <Empty lang={lang} searching={searching} />}
      {categories.map((category) => (
        <Shelf
          key={category.id}
          category={category}
          lang={lang}
          imageUrl={imageUrl}
          open={open}
          quick={quick}
        />
      ))}
    </div>
  );
}

/* ---- 🔴 Swipe & Pick: one card at a time, right adds it, left skips it ---- */
function SwipeBody({
  categories,
  lang,
  imageUrl,
  open,
  quick,
  searching,
  openList,
  listCount,
}: BodyProps) {
  const ar = lang === 'ar';
  const [picked, setPicked] = useState('all');
  const pool = (
    picked === 'all' ? categories : categories.filter((entry) => entry.id === picked)
  ).flatMap((category) => category.items.filter((item) => item.available));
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
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const item = pool[at];
  const below = pool[at + 1];
  const decide = (way: -1 | 1) => {
    if (!item || leaving) return;
    const name = menuText(item.name, lang);
    if (way === 1 && hasChoices(item)) {
      open(item);
      setNote('');
    } else if (way === 1) {
      quick(item);
      setNote((ar ? 'اتضاف لقايمتك: ' : 'Added to your list: ') + name);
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
    const width = event.currentTarget.offsetWidth;
    if (Math.abs(dx) > width * 0.28) decide(dx > 0 ? 1 : -1);
    else {
      if (Math.abs(dx) < 6 && item) open(item);
      setDx(0);
    }
  };
  const options = [
    { id: 'all', name: ar ? 'الكل' : 'All' },
    ...categories.map((entry) => ({ id: entry.id, name: menuText(entry.name, lang) })),
  ];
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
        <span className={'mv-swipe-art' + (entry.cutout ? ' cut' : '')}>
          {pictured(entry) && <Blob at={at} />}
          <Art item={entry} lang={lang} imageUrl={imageUrl} />
        </span>
        <span className="mv-swipe-copy">
          <strong dir="auto">{menuText(entry.name, lang)}</strong>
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
              {ar ? 'ضيف' : 'Add'}
            </b>
            <b
              className="mv-swipe-stamp skip"
              style={{ opacity: Math.min(1, Math.max(0, -shift / 90)) }}
            >
              {ar ? 'عدّي' : 'Skip'}
            </b>
          </>
        )}
      </div>
    );
  };
  return (
    <div className="mv-swipe">
      {categories.length > 1 && (
        <Chips
          label={ar ? 'أقسام المنيو' : 'Menu sections'}
          options={options}
          current={picked}
          pick={setPicked}
        />
      )}
      {!pool.length ? (
        <Empty lang={lang} searching={searching} />
      ) : item ? (
        <>
          <p className="mv-swipe-count">
            {ar ? `${at + 1} من ${pool.length}` : `${at + 1} of ${pool.length}`}
          </p>
          <div className="mv-swipe-deck">
            {below && card(below, false)}
            {card(item, true)}
          </div>
          <div className="mv-swipe-buttons">
            <button
              type="button"
              className="small"
              aria-label={ar ? 'ارجع للي قبله' : 'Back to the last one'}
              disabled={at === 0 || !!leaving}
              onClick={() => {
                setAt(at - 1);
                setNote('');
              }}
            >
              <MenuIcon name="undo" size={20} />
            </button>
            <button type="button" aria-label={ar ? 'عدّي' : 'Skip'} onClick={() => decide(-1)}>
              <MenuIcon name="close" size={26} />
            </button>
            <button
              type="button"
              className="yes"
              aria-label={(ar ? 'ضيف لقايمتي: ' : 'Add to my list: ') + menuText(item.name, lang)}
              onClick={() => decide(1)}
            >
              <MenuIcon name="heart" size={28} />
            </button>
            <button
              type="button"
              className="small"
              aria-label={(ar ? 'تفاصيل ' : 'Details of ') + menuText(item.name, lang)}
              onClick={() => open(item)}
            >
              <MenuIcon name="grid" size={20} />
            </button>
          </div>
          <p className="mv-swipe-hint" role="status">
            {note || (ar ? 'اسحب يمين تضيف، وشمال تعدّي' : 'Swipe right to add, left to skip')}
          </p>
        </>
      ) : (
        <div className="mv-swipe-end">
          <MenuIcon name="star" size={40} />
          <h3>{ar ? 'شُفت كل الأصناف' : 'You’ve seen them all'}</h3>
          <button type="button" className="mv-main-button" onClick={() => setAt(0)}>
            <span>{ar ? 'ابدأ من الأول' : 'Start over'}</span>
            <MenuIcon name="undo" size={20} />
          </button>
          {listCount > 0 && (
            <button type="button" className="mv-ghost" onClick={openList}>
              {ar ? 'افتح قايمتي' : 'Open my list'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** The body of the menu in one of the seven styles. */
export function StyleBody({ style, ...props }: BodyProps & { style: MenuStyle }) {
  switch (style) {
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
    default:
      return null;
  }
}
