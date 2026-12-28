import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type {
  ImageFit,
  MenuGroup,
  MenuItem,
  MenuOption,
} from '../../../../../packages/contracts/src/merchant-menu.js';
import {
  allergenNames,
  formatPrice,
  linePrice,
  menuText,
  type ListLine,
} from '../merchant-menu-format.js';
import { MenuIcon } from './menu-art.js';
import { Count, Marks, pictured, Price, ProductImage, type ImageUrl } from './menu-bits.js';

/*
 * Choosing an item: size, the shop's choice groups (milk, sugar, a sauce…), extras, a note and how
 * many. Built from what the shop set for that item only. Two presentations share one state:
 * everything on one sheet (or page), or one step at a time.
 */

type Props = {
  item: MenuItem;
  lang: Language;
  imageUrl: ImageUrl;
  fit: ImageFit;
  notes: boolean;
  add: (line: ListLine) => void;
};

function useChoice(item: MenuItem) {
  const [size, setSize] = useState(0);
  const [choices, setChoices] = useState<number[][]>(() => (item.groups ?? []).map(() => []));
  const [extras, setExtras] = useState<number[]>([]);
  const [count, setCount] = useState(1);
  const [note, setNote] = useState('');
  const groups = item.groups ?? [];
  const missing = groups.flatMap((group, at) =>
    group.required && !choices[at]?.length ? [at] : [],
  );
  const pick = (at: number, index: number) => {
    const group = groups[at]!;
    const current = choices[at] ?? [];
    const next = !group.multiple
      ? [index]
      : current.includes(index)
        ? current.filter((value) => value !== index)
        : current.length < (group.max ?? group.options.length)
          ? [...current, index].sort((a, b) => a - b)
          : current;
    setChoices(choices.map((entry, place) => (place === at ? next : entry)));
  };
  const toggleExtra = (index: number) =>
    setExtras(
      extras.includes(index)
        ? extras.filter((value) => value !== index)
        : [...extras, index].sort((a, b) => a - b),
    );
  const line = (): ListLine => ({
    item: item.id,
    size,
    extras,
    count,
    ...(groups.length && { choices }),
    ...(note.trim() && { note: note.trim().slice(0, 140) }),
  });
  const price = linePrice(item, { size, extras, choices }) * count;
  return {
    size,
    setSize,
    choices,
    pick,
    extras,
    toggleExtra,
    count,
    setCount,
    note,
    setNote,
    missing,
    line,
    price,
  };
}
type Choice = ReturnType<typeof useChoice>;

/** Under the name, whole when it is short; a long one opens, so the sizes stay on the screen. */
function Description({ item, lang }: { item: MenuItem; lang: Language }) {
  const text = menuText(item.description, lang);
  const [whole, setWhole] = useState(text.length < 130);
  if (!text) return null;
  return (
    <p className={'mv-about' + (whole ? '' : ' cut')} dir="auto">
      <span>{text}</span>
      {!whole && (
        <button type="button" onClick={() => setWhole(true)}>
          {lang === 'ar' ? 'المزيد' : 'More'}
        </button>
      )}
    </p>
  );
}

/** Calories and what the item contains, when the shop wrote them. */
function Facts({ item, lang }: { item: MenuItem; lang: Language }) {
  const ar = lang === 'ar';
  if (item.calories === undefined && !item.allergens?.length) return null;
  return (
    <dl className="mv-facts">
      {item.calories !== undefined && (
        <div>
          <dt>{ar ? 'السعرات' : 'Calories'}</dt>
          <dd>{ar ? `${item.calories} سعر` : `${item.calories} kcal`}</dd>
        </div>
      )}
      {!!item.allergens?.length && (
        <div>
          <dt>{ar ? 'فيه مسببات حساسية' : 'Contains allergens'}</dt>
          <dd>
            {item.allergens.map((entry) => allergenNames[entry][lang]).join(ar ? '، ' : ', ')}
          </dd>
        </div>
      )}
    </dl>
  );
}

const groupHint = (group: MenuGroup, lang: Language) => {
  const ar = lang === 'ar';
  const parts = [
    group.required ? (ar ? 'مطلوب' : 'Required') : ar ? 'اختياري' : 'Optional',
    ...(group.multiple ? [] : [ar ? 'اختار 1' : 'choose 1']),
  ];
  if (group.multiple && group.max && group.max < group.options.length)
    parts.push(ar ? `لحد ${group.max}` : `up to ${group.max}`);
  return parts.join(' · ');
};

function OptionList({
  name,
  legend,
  hint,
  options,
  kind,
  checked,
  toggle,
  lang,
  added,
  disabled,
  tiles,
  cards,
}: {
  name: string;
  legend: ReactNode;
  hint?: string;
  options: MenuOption[];
  kind: 'radio' | 'checkbox';
  checked: (index: number) => boolean;
  toggle: (index: number) => void;
  lang: Language;
  /** Prices are added to the item's (extras, choices) rather than being its price (sizes). */
  added: boolean;
  disabled: boolean;
  tiles?: boolean;
  /** Name and price in cards side by side, for the sizes on the item's sheet. */
  cards?: boolean;
}) {
  return (
    <fieldset className={'mv-options' + (tiles ? ' tiles' : cards ? ' cards' : '')}>
      <legend>
        <span>{legend}</span>
        {hint && <small>{hint}</small>}
      </legend>
      <div className="mv-option-list">
        {options.map((entry, index) => (
          <label key={index} className="mv-option">
            <input
              type={kind}
              name={name}
              checked={checked(index)}
              disabled={disabled}
              onChange={() => toggle(index)}
            />
            {tiles && kind === 'radio' && added === false && (
              <span
                className="mv-cup"
                aria-hidden="true"
                style={
                  {
                    '--grow': String(0.72 + (0.42 * index) / Math.max(1, options.length - 1)),
                  } as CSSProperties
                }
              >
                <MenuIcon name="cold" size={28} />
              </span>
            )}
            <span dir="auto">{menuText(entry.name, lang)}</span>
            {(!added || entry.price > 0) && (
              <bdi>
                {added && '+ '}
                {formatPrice(entry.price, lang)}
              </bdi>
            )}
            <i className="mv-tick" aria-hidden="true">
              <MenuIcon name="check" size={14} />
            </i>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const Sizes = ({
  item,
  lang,
  choice,
  tiles,
}: {
  item: MenuItem;
  lang: Language;
  choice: Choice;
  tiles?: boolean;
}) =>
  item.sizes?.length ? (
    <OptionList
      name={'mv-size-' + item.id}
      legend={lang === 'ar' ? 'الحجم' : 'Size'}
      options={item.sizes}
      kind="radio"
      checked={(index) => choice.size === index}
      toggle={choice.setSize}
      lang={lang}
      added={false}
      disabled={!item.available}
      tiles={tiles}
      cards={!tiles}
    />
  ) : null;
const Group = ({
  item,
  at,
  lang,
  choice,
  tiles,
}: {
  item: MenuItem;
  at: number;
  lang: Language;
  choice: Choice;
  tiles?: boolean;
}) => {
  const group = item.groups![at]!;
  return (
    <OptionList
      name={'mv-group-' + group.id}
      legend={menuText(group.name, lang)}
      hint={groupHint(group, lang)}
      options={group.options}
      kind={group.multiple ? 'checkbox' : 'radio'}
      checked={(index) => !!choice.choices[at]?.includes(index)}
      toggle={(index) => choice.pick(at, index)}
      lang={lang}
      added
      disabled={!item.available}
      tiles={tiles}
    />
  );
};
const Extras = ({
  item,
  lang,
  choice,
  tiles,
}: {
  item: MenuItem;
  lang: Language;
  choice: Choice;
  tiles?: boolean;
}) =>
  item.extras?.length ? (
    <OptionList
      name={'mv-extras-' + item.id}
      legend={lang === 'ar' ? 'إضافات' : 'Extras'}
      hint={lang === 'ar' ? 'اختياري' : 'Optional'}
      options={item.extras}
      kind="checkbox"
      checked={(index) => choice.extras.includes(index)}
      toggle={choice.toggleExtra}
      lang={lang}
      added
      disabled={!item.available}
      tiles={tiles}
    />
  ) : null;
const Note = ({ lang, choice }: { lang: Language; choice: Choice }) => (
  <label className="mv-note">
    <span>{lang === 'ar' ? 'ملاحظة (اختياري)' : 'Note (optional)'}</span>
    <textarea
      rows={2}
      maxLength={140}
      dir="auto"
      value={choice.note}
      placeholder={lang === 'ar' ? 'مثلًا: من غير سكر' : 'e.g. no sugar, please'}
      onChange={(event) => choice.setNote(event.target.value)}
    />
  </label>
);

function AddBar({
  item,
  lang,
  choice,
  add,
  label,
}: {
  item: MenuItem;
  lang: Language;
  choice: Choice;
  add: (line: ListLine) => void;
  label?: string;
}) {
  const ar = lang === 'ar';
  if (!item.available)
    return (
      <p className="mv-sold">{ar ? 'الصنف ده خلص دلوقتي.' : 'This item is sold out right now.'}</p>
    );
  const group = choice.missing.length ? item.groups![choice.missing[0]!]! : undefined;
  return (
    <div className="mv-add">
      <Count
        lang={lang}
        name={menuText(item.name, lang)}
        count={choice.count}
        change={choice.setCount}
      />
      <button
        type="button"
        className="mv-main-button"
        disabled={!!group}
        onClick={() => add(choice.line())}
      >
        <span>
          {group
            ? (ar ? 'اختار ' : 'Choose ') + menuText(group.name, lang)
            : (label ?? (ar ? 'ضيف للطلب' : 'Add to order'))}
        </span>
        <bdi>{formatPrice(choice.price, lang)}</bdi>
      </button>
    </div>
  );
}

/** The item on a menu that takes no orders: what there is and what it costs, nothing to choose. */
export function ItemPrices({
  item,
  lang,
  imageUrl,
  fit,
}: Pick<Props, 'item' | 'lang' | 'imageUrl' | 'fit'>) {
  const ar = lang === 'ar';
  const list = (key: string, title: string, options: MenuOption[], added: boolean) => (
    <section key={key} className="mv-prices">
      <h4 dir="auto">{title}</h4>
      <ul>
        {options.map((entry, index) => (
          <li key={index}>
            <span dir="auto">{menuText(entry.name, lang)}</span>
            {(!added || entry.price > 0) && (
              <bdi>
                {added && '+ '}
                {formatPrice(entry.price, lang)}
              </bdi>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <div className={'mv-detail' + (pictured(item) ? '' : ' text-only')}>
      {pictured(item) && (
        <ProductImage item={item} imageUrl={imageUrl} fit={fit} large className="mv-detail-art" />
      )}
      <div className="mv-dialog-copy">
        <h3 dir="auto">{menuText(item.name, lang)}</h3>
        <Description item={item} lang={lang} />
        {!item.sizes?.length && <Price item={item} lang={lang} />}
        <Marks item={item} lang={lang} />
        {!!item.sizes?.length && list('sizes', ar ? 'الأحجام' : 'Sizes', item.sizes, false)}
        {(item.groups ?? []).map((group) =>
          list(group.id, menuText(group.name, lang), group.options, true),
        )}
        {!!item.extras?.length && list('extras', ar ? 'إضافات' : 'Extras', item.extras, true)}
        <Facts item={item} lang={lang} />
      </div>
    </div>
  );
}

/** Everything on one sheet: the picture, the words, each choice, then the add bar. */
export function ItemDetails({ item, lang, imageUrl, fit, notes, add }: Props) {
  const choice = useChoice(item);
  const name = menuText(item.name, lang);
  return (
    <div className={'mv-detail' + (pictured(item) ? '' : ' text-only')}>
      {pictured(item) && (
        <ProductImage item={item} imageUrl={imageUrl} fit={fit} large className="mv-detail-art" />
      )}
      <div className="mv-dialog-copy">
        <h3 dir="auto">{name}</h3>
        <Description item={item} lang={lang} />
        <span className="mv-price">
          <bdi>{formatPrice(linePrice(item, { size: choice.size, extras: [] }), lang)}</bdi>
        </span>
        <Marks item={item} lang={lang} />
        <Sizes item={item} lang={lang} choice={choice} />
        {(item.groups ?? []).map((group, at) => (
          <Group key={group.id} item={item} at={at} lang={lang} choice={choice} />
        ))}
        <Extras item={item} lang={lang} choice={choice} />
        <Facts item={item} lang={lang} />
        {notes && item.available && <Note lang={lang} choice={choice} />}
        <AddBar item={item} lang={lang} choice={choice} add={add} />
      </div>
    </div>
  );
}

type Step = { key: string; label: string; body: ReactNode; blocked?: boolean };
/** One choice per screen, only the ones this item has, then a review with the note and count. */
export function ItemSteps({ item, lang, imageUrl, fit, notes, add }: Props) {
  const ar = lang === 'ar';
  const choice = useChoice(item);
  const [step, setStep] = useState(0);
  const name = menuText(item.name, lang);
  const description = menuText(item.description, lang);
  const steps: Step[] = [
    ...(item.sizes?.length
      ? [
          {
            key: 'size',
            label: ar ? 'الحجم' : 'Size',
            body: <Sizes item={item} lang={lang} choice={choice} tiles />,
          },
        ]
      : []),
    ...(item.groups ?? []).map((group, at) => ({
      key: group.id,
      label: menuText(group.name, lang),
      body: <Group item={item} at={at} lang={lang} choice={choice} tiles />,
      blocked: choice.missing.includes(at),
    })),
    ...(item.extras?.length
      ? [
          {
            key: 'extras',
            label: ar ? 'الإضافات' : 'Extras',
            body: <Extras item={item} lang={lang} choice={choice} tiles />,
          },
        ]
      : []),
    {
      key: 'review',
      label: ar ? 'التأكيد' : 'Review',
      body: (
        <div className="mv-review">
          {choice.line() && (
            <dl>
              {[
                ...(item.sizes?.length
                  ? [[ar ? 'الحجم' : 'Size', menuText(item.sizes[choice.size]!.name, lang)]]
                  : []),
                ...(item.groups ?? []).flatMap((group, at) =>
                  choice.choices[at]?.length
                    ? [
                        [
                          menuText(group.name, lang),
                          choice.choices[at]!.map((index) =>
                            menuText(group.options[index]!.name, lang),
                          ).join(ar ? '، ' : ', '),
                        ],
                      ]
                    : [],
                ),
                ...(choice.extras.length
                  ? [
                      [
                        ar ? 'الإضافات' : 'Extras',
                        choice.extras
                          .map((index) => menuText(item.extras![index]!.name, lang))
                          .join(ar ? '، ' : ', '),
                      ],
                    ]
                  : []),
              ].map(([term, value]) => (
                <div key={term}>
                  <dt>{term}</dt>
                  <dd dir="auto">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          <Facts item={item} lang={lang} />
          {notes && item.available && <Note lang={lang} choice={choice} />}
        </div>
      ),
    },
  ];
  const current = steps[Math.min(step, steps.length - 1)]!;
  const next = steps[step + 1];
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
              key={entry.key}
              className={at < step ? 'done' : at === step ? 'now' : undefined}
              aria-current={at === step ? 'step' : undefined}
            >
              <span>{at < step ? <MenuIcon name="check" size={14} /> : at + 1}</span>
              <small dir="auto">{entry.label}</small>
            </li>
          ))}
        </ol>
      )}
      {pictured(item) && (
        <ProductImage item={item} imageUrl={imageUrl} fit={fit} large className="mv-build-art" />
      )}
      <h3 dir="auto">{name}</h3>
      <span className="mv-pill">
        <bdi>{formatPrice(choice.price, lang)}</bdi>
      </span>
      {step === 0 && description && <p dir="auto">{description}</p>}
      <div className="mv-step-body">{current.body}</div>
      {next ? (
        item.available ? (
          <div className="mv-add">
            <button
              type="button"
              className="mv-main-button"
              disabled={current.blocked}
              onClick={() => setStep(step + 1)}
            >
              <span>
                {current.blocked
                  ? (ar ? 'اختار ' : 'Choose ') + current.label
                  : (ar ? 'التالي · ' : 'Next · ') + next.label}
              </span>
              <span className="mv-flip">
                <MenuIcon name="arrow" size={22} />
              </span>
            </button>
          </div>
        ) : (
          <p className="mv-sold">
            {ar ? 'الصنف ده خلص دلوقتي.' : 'This item is sold out right now.'}
          </p>
        )
      ) : (
        <AddBar item={item} lang={lang} choice={choice} add={add} />
      )}
    </div>
  );
}
