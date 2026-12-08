import { useState } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type { MenuItem, MenuOption } from '../../../../../packages/contracts/src/merchant-menu.js';
import { parsePrice, priceInput } from '../merchant-menu-format.js';

function OptionRow({
  option,
  lang,
  both,
  extra,
  change,
  remove,
}: {
  option: MenuOption;
  lang: Language;
  both: boolean;
  extra: boolean;
  change: (option: MenuOption) => void;
  remove: () => void;
}) {
  const ar = lang === 'ar';
  const [typed, setTyped] = useState<string>();
  const languages: Language[] = both ? [lang, ar ? 'en' : 'ar'] : [lang];
  return (
    <li>
      {languages.map((language) => (
        <input
          key={language}
          data-option-name
          lang={language}
          dir={language === 'ar' ? 'rtl' : 'ltr'}
          maxLength={40}
          aria-label={
            (ar ? 'الاسم' : 'Name') + (language === lang ? '' : ar ? ' بالإنجليزي' : ' in Arabic')
          }
          placeholder={language === 'ar' ? 'الاسم' : 'Name'}
          value={option.name[language]}
          onChange={(event) =>
            change({ ...option, name: { ...option.name, [language]: event.target.value } })
          }
        />
      ))}
      <input
        className="me-option-price"
        inputMode="decimal"
        dir="ltr"
        autoComplete="off"
        aria-label={extra ? (ar ? 'بيزود كام' : 'Adds to the price') : ar ? 'السعر' : 'Price'}
        value={typed ?? priceInput(option.price)}
        aria-invalid={typed !== undefined && parsePrice(typed) === undefined ? true : undefined}
        onChange={(event) => {
          setTyped(event.target.value);
          const cents = parsePrice(event.target.value);
          if (cents !== undefined) change({ ...option, price: cents });
        }}
        // Anything unreadable goes back to the last good price.
        onBlur={() => setTyped(undefined)}
      />
      <button
        type="button"
        className="me-icon-button"
        aria-label={ar ? 'شيل' : 'Remove'}
        onClick={remove}
      >
        ×
      </button>
    </li>
  );
}

/** Sizes (each with its own price) and extras (added to it). Both optional. */
export function OptionRows({
  item,
  lang,
  both,
  update,
}: {
  item: MenuItem;
  lang: Language;
  both: boolean;
  update: (item: MenuItem) => void;
}) {
  const ar = lang === 'ar';
  const sizes = item.sizes ?? [];
  const extras = item.extras ?? [];
  const setSizes = (next: MenuOption[]) =>
    update(
      next.length < 2
        ? { ...item, sizes: undefined, price: next[0]?.price ?? item.price }
        : { ...item, sizes: next, price: Math.min(...next.map((size) => size.price)) },
    );
  const setExtras = (next: MenuOption[]) =>
    update({ ...item, extras: next.length ? next : undefined });
  const rows = (list: MenuOption[], set: (next: MenuOption[]) => void, extra: boolean) => (
    <ul className="me-options">
      {list.map((option, index) => (
        <OptionRow
          // Rows have no id; the count changes when one is removed, which resets typed text.
          key={list.length + '-' + index}
          option={option}
          lang={lang}
          both={both}
          extra={extra}
          change={(next) => set(list.map((entry, at) => (at === index ? next : entry)))}
          remove={() => set(list.filter((_, at) => at !== index))}
        />
      ))}
    </ul>
  );
  return (
    <div className="me-option-groups">
      {sizes.length > 0 && <strong>{ar ? 'الأحجام وسعر كل حجم' : 'Sizes and their prices'}</strong>}
      {rows(sizes, setSizes, false)}
      {sizes.length < 5 && (
        <button
          type="button"
          className="text-button me-more"
          onClick={() =>
            setSizes(
              sizes.length
                ? [...sizes, { name: { ar: '', en: '' }, price: sizes[sizes.length - 1]!.price }]
                : [
                    { name: { ar: 'وسط', en: 'Medium' }, price: item.price },
                    { name: { ar: 'كبير', en: 'Large' }, price: item.price },
                  ],
            )
          }
        >
          {sizes.length ? (ar ? '+ حجم كمان' : '+ Another size') : ar ? '+ أحجام' : '+ Sizes'}
        </button>
      )}
      {extras.length > 0 && (
        <strong>{ar ? 'الإضافات وبتزود كام' : 'Extras and what they add'}</strong>
      )}
      {rows(extras, setExtras, true)}
      {extras.length < 10 && (
        <button
          type="button"
          className="text-button me-more"
          onClick={() => setExtras([...extras, { name: { ar: '', en: '' }, price: 0 }])}
        >
          {extras.length ? (ar ? '+ إضافة كمان' : '+ Another extra') : ar ? '+ إضافات' : '+ Extras'}
        </button>
      )}
    </div>
  );
}
