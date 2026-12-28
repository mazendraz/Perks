import { useEffect, useRef, useState } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import {
  menuAllergens,
  menuTags,
  type MenuItem,
  type MerchantMenu,
} from '../../../../../packages/contracts/src/merchant-menu.js';
import {
  allergenNames,
  menuText,
  parsePrice,
  priceInput,
  priceProblem,
  type MenuField,
} from '../merchant-menu-format.js';
import { Icon } from '../../../../../packages/ui/src/Icon.js';
import { tagNames } from './CustomerList.js';
import { GroupRows, OptionRows } from './OptionRows.js';
import { PhotoPick, type PendingPhoto, type PickedPhoto } from './PhotoPick.js';

export type SheetState =
  { mode: 'edit'; itemId: string } | { mode: 'new'; categoryId: string; itemId: string };
export type Upload = {
  status: 'uploading' | 'failed' | 'done';
  preview: string;
  base64: string;
  assetId?: string;
  error?: string;
};

/** What became of removing a photo's background: the new image, or why there is none. */
export type Cutout = { state: 'busy' | 'none' | 'failed' | 'done'; id?: string; off?: boolean };

const blank = () => ({ ar: '', en: '' });

export function ItemSheet({
  sheet,
  menu,
  lang,
  prices,
  upload,
  imageUrl,
  cutouts,
  setCutout,
  errorFor,
  close,
  changeItem,
  moveItem,
  typePrice,
  tidyPrice,
  addItem,
  removeItem,
  startUpload,
  retryUpload,
}: {
  sheet: SheetState;
  menu: MerchantMenu;
  lang: Language;
  prices: Record<string, string>;
  upload?: Upload;
  imageUrl: (id: string) => string;
  cutouts: Record<string, Cutout>;
  /** Turns the background off or back on for a photo. */
  setCutout: (itemId: string, image: string, on: boolean) => void;
  errorFor: (field: MenuField, itemId?: string) => string | undefined;
  close: () => void;
  changeItem: (item: MenuItem) => void;
  moveItem: (itemId: string, categoryId: string) => void;
  typePrice: (item: MenuItem, text: string) => void;
  tidyPrice: (item: MenuItem) => void;
  addItem: (categoryId: string, item: MenuItem, more: boolean) => void;
  removeItem: (itemId: string) => void;
  startUpload: (id: string, photo: PickedPhoto) => void;
  retryUpload: (id: string) => void;
}) {
  const ar = lang === 'ar';
  const other: Language = ar ? 'en' : 'ar';
  const dialog = useRef<HTMLDialogElement>(null);
  const isNew = sheet.mode === 'new';
  const found = menu.categories
    .flatMap((category) => category.items.map((item) => ({ item, category })))
    .find((entry) => entry.item.id === sheet.itemId);
  const [draft, setDraft] = useState<MenuItem>(() => ({
    id: sheet.itemId,
    name: blank(),
    description: blank(),
    price: 0,
    available: true,
    image: null,
    featured: false,
  }));
  const [draftPrice, setDraftPrice] = useState('');
  const [categoryId, setCategoryId] = useState(
    sheet.mode === 'new' ? sheet.categoryId : (found?.category.id ?? ''),
  );
  const pending: PendingPhoto = useRef(null);
  const [framing, setFraming] = useState(false);
  const [tried, setTried] = useState(false);
  const item = isNew ? draft : found?.item;
  const [showDescription, setShowDescription] = useState(
    () => !!item && !!(item.description.ar || item.description.en),
  );
  const [showOther, setShowOther] = useState(
    () => !!item && !!(item.name[other] || item.description[other]),
  );

  const [showFacts, setShowFacts] = useState(
    () => !!item && (!!item.minutes || item.calories !== undefined || !!item.allergens?.length),
  );

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    // Ready to type: a new item starts at its name.
    if (isNew) element?.querySelector<HTMLInputElement>('[data-sheet-name]')?.focus();
  }, []);
  // The item was deleted elsewhere (or undone away): nothing left to edit.
  useEffect(() => {
    if (!isNew && !found) close();
  }, [isNew, found]);
  if (!item) return null;

  /** A whole number from what was typed; an empty box is no number at all. */
  const whole = (value: string, most: number) => {
    const digits = value
      .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
      .replace(/\D/g, '');
    return digits ? Math.min(most, Number(digits)) : undefined;
  };
  const update = (next: MenuItem) => (isNew ? setDraft(next) : changeItem(next));
  const nameError = isNew
    ? tried && !menuText(draft.name, lang)
      ? ar
        ? 'اكتب اسم الصنف.'
        : 'Enter the item name.'
      : undefined
    : errorFor(`item-${item.id}-name`);
  const priceText = isNew ? draftPrice : (prices[item.id] ?? priceInput(item.price));
  const priceError = isNew
    ? (tried || draftPrice.trim()) && priceProblem(draftPrice, lang)
    : errorFor(`item-${item.id}-price`, item.id);
  // A new item isn't in the menu yet, so its photo lives in the upload.
  const image = item.image ?? (isNew ? upload?.assetId : undefined) ?? null;
  const cutout = image ? cutouts[image] : undefined;
  const cutoutId = item.cutout ?? (isNew && !cutout?.off ? cutout?.id : undefined);
  const photo = cutoutId ? imageUrl(cutoutId) : image ? imageUrl(image) : upload?.preview;
  const usePhoto = (picked: PickedPhoto) => {
    if (isNew) setDraft({ ...draft, image: null, cutout: null });
    else if (item.image) changeItem({ ...item, image: null, cutout: null });
    startUpload(item.id, picked);
  };
  /** "Done" keeps a photo that is still being framed, like every other edit here. */
  const keepPending = () => {
    const picked = pending.current?.();
    if (picked) usePhoto(picked);
  };
  const finish = () => {
    if (!isNew) keepPending();
    close();
  };

  const add = (more: boolean) => {
    const cents = draft.sizes?.length ? draft.price : parsePrice(draftPrice);
    const unnamed = [
      ...(draft.sizes ?? []),
      ...(draft.extras ?? []),
      ...(draft.groups ?? []).flatMap((group) => [group, ...group.options]),
    ].some((option) => !menuText(option.name, lang));
    if (!menuText(draft.name, lang) || cents === undefined || unnamed) {
      setTried(true);
      dialog.current
        ?.querySelector<HTMLInputElement>(
          !menuText(draft.name, lang)
            ? '[data-sheet-name]'
            : cents === undefined
              ? '[data-sheet-price]'
              : '[data-option-name]:placeholder-shown',
        )
        ?.focus();
      return;
    }
    const framed = !!pending.current;
    keepPending();
    addItem(
      categoryId,
      {
        ...draft,
        price: cents,
        // A photo framed just now is still uploading; it joins the item when it arrives.
        image: framed ? null : image,
        cutout: framed ? null : (cutoutId ?? null),
      },
      more,
    );
  };

  return (
    <dialog
      ref={dialog}
      className="me-sheet"
      aria-labelledby="me-sheet-title"
      onClose={close}
      onCancel={(event) => {
        event.preventDefault();
        finish();
      }}
    >
      <form
        method="dialog"
        className="me-sheet-body"
        onSubmit={(event) => {
          event.preventDefault();
          if (isNew) add(false);
          else finish();
        }}
      >
        <header className="me-sheet-head">
          <h3 id="me-sheet-title">
            {isNew ? (ar ? 'صنف جديد' : 'New item') : ar ? 'تعديل الصنف' : 'Edit item'}
          </h3>
          <button
            type="button"
            className="me-icon-button"
            aria-label={ar ? 'اقفل' : 'Close'}
            onClick={finish}
          >
            ×
          </button>
        </header>

        <div className="me-sheet-photo">
          {!framing &&
            (photo ? (
              <img src={photo} alt="" className={cutoutId ? 'cutout' : undefined} />
            ) : (
              <span className="me-sheet-photo-empty" aria-hidden="true">
                <Icon name="camera" size={34} />
              </span>
            ))}
          {image && !framing && (
            <div className="me-cutout">
              <label className="me-switch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={!!cutoutId || (cutout?.state === 'busy' && !cutout.off)}
                  disabled={cutout?.state === 'busy' || cutout?.state === 'none'}
                  onChange={(event) => {
                    if (!event.target.checked) update({ ...item, cutout: null });
                    else if (cutout?.id) update({ ...item, cutout: cutout.id });
                    setCutout(item.id, image, event.target.checked);
                  }}
                />
                <span>{ar ? 'من غير خلفية' : 'No background'}</span>
              </label>
              {cutout && cutout.state !== 'done' && !cutoutId && (
                <small role="status">
                  {cutout.state === 'busy'
                    ? ar
                      ? 'بنشيل الخلفية…'
                      : 'Removing the background…'
                    : cutout.state === 'none'
                      ? ar
                        ? 'المنتج مش واضح لوحده، فالصورة هتبان كاملة. صوّره على خلفية سادة.'
                        : 'No clear product here, so the whole photo shows. Try a plain background.'
                      : ar
                        ? 'الخلفية ماتشالتش. جرّب تاني.'
                        : 'The background wasn’t removed. Try again.'}
                </small>
              )}
            </div>
          )}
          {image && !cutoutId && !framing && (
            <div className="me-photo-frame">
              <fieldset className="me-choices me-segment">
                <legend>{ar ? 'الصورة في إطارها' : 'In its frame'}</legend>
                {(
                  [
                    ['auto', ar ? 'تلقائي' : 'Automatic'],
                    ['fit', ar ? 'كلها' : 'Whole'],
                    ['fill', ar ? 'تملاه' : 'Fill'],
                  ] as const
                ).map(([value, label]) => (
                  <label key={value} className="me-choice">
                    <input
                      type="radio"
                      name={'item-fit-' + item.id}
                      checked={(item.fit ?? 'auto') === value}
                      onChange={() =>
                        update({ ...item, fit: value === 'auto' ? undefined : value })
                      }
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </fieldset>
              {item.fit !== 'fit' && (
                <fieldset className="me-focus">
                  <legend>{ar ? 'لو اتقصت، الجزء المهم' : 'If cropped, keep in view'}</legend>
                  <div className="me-focus-grid" style={{ backgroundImage: `url(${photo})` }}>
                    {[0, 50, 100].flatMap((y) =>
                      [0, 50, 100].map((x) => {
                        const on = (item.focus?.x ?? 50) === x && (item.focus?.y ?? 50) === y;
                        return (
                          <label key={x + '-' + y}>
                            <input
                              type="radio"
                              name={'item-focus-' + item.id}
                              checked={on}
                              aria-label={`${x}% ${y}%`}
                              onChange={() =>
                                update({
                                  ...item,
                                  focus: x === 50 && y === 50 ? undefined : { x, y },
                                })
                              }
                            />
                          </label>
                        );
                      }),
                    )}
                  </div>
                </fieldset>
              )}
            </div>
          )}
          {upload?.status === 'uploading' && (
            <span className="me-upload-state" role="status">
              {ar ? 'الصورة بتترفع…' : 'Uploading photo…'}
            </span>
          )}
          {upload?.status === 'failed' && !item.image && (
            <span className="me-upload-state failed" role="alert">
              {ar ? 'الصورة ماترفعتش. ' : 'The photo didn’t upload. '}
              <button type="button" className="text-button" onClick={() => retryUpload(item.id)}>
                {ar ? 'جرّب تاني' : 'Try again'}
              </button>
            </span>
          )}
          <div className="me-sheet-photo-actions">
            <PhotoPick
              ar={ar}
              aspect={1}
              label={
                photo
                  ? ar
                    ? 'غيّر الصورة'
                    : 'Change photo'
                  : ar
                    ? 'صوّر أو اختار صورة'
                    : 'Take or choose a photo'
              }
              pending={pending}
              onFraming={setFraming}
              onPicked={usePhoto}
            />
            {item.image && (
              <button
                type="button"
                className="text-button"
                onClick={() => update({ ...item, image: null, cutout: null })}
              >
                {ar ? 'شيل الصورة' : 'Remove photo'}
              </button>
            )}
          </div>
        </div>

        <label className="me-field">
          <span>{ar ? 'اسم الصنف' : 'Item name'}</span>
          <input
            data-sheet-name
            data-field={isNew ? undefined : `item-${item.id}-name`}
            lang={lang}
            dir={ar ? 'rtl' : 'ltr'}
            maxLength={100}
            value={item.name[lang]}
            aria-invalid={nameError ? true : undefined}
            onChange={(event) =>
              update({ ...item, name: { ...item.name, [lang]: event.target.value } })
            }
          />
          {nameError && <small className="me-error">{nameError}</small>}
        </label>

        <div className="me-field-row">
          <label className="me-field">
            <span>{ar ? 'السعر بالجنيه' : 'Price (EGP)'}</span>
            <input
              data-sheet-price
              inputMode="decimal"
              dir="ltr"
              autoComplete="off"
              placeholder={ar ? 'مثلاً 45' : 'e.g. 45'}
              value={item.sizes?.length ? priceInput(item.price) : priceText}
              disabled={!!item.sizes?.length}
              aria-invalid={priceError ? true : undefined}
              onChange={(event) =>
                isNew ? setDraftPrice(event.target.value) : typePrice(item, event.target.value)
              }
              onBlur={() => {
                if (isNew) {
                  const cents = parsePrice(draftPrice);
                  if (cents !== undefined) setDraftPrice(priceInput(cents));
                } else tidyPrice(item);
              }}
            />
            {item.sizes?.length ? (
              <small>{ar ? 'أقل سعر في الأحجام' : 'The lowest size price'}</small>
            ) : null}
            {!item.sizes?.length && priceError && <small className="me-error">{priceError}</small>}
          </label>
          <label className="me-field">
            <span>{ar ? 'القسم' : 'Category'}</span>
            <select
              value={categoryId}
              onChange={(event) => {
                setCategoryId(event.target.value);
                if (!isNew) moveItem(item.id, event.target.value);
              }}
            >
              {menu.categories.map((category, index) => (
                <option key={category.id} value={category.id}>
                  {menuText(category.name, lang) || (ar ? 'قسم ' : 'Category ') + (index + 1)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="me-toggles">
          <label className="me-switch">
            <input
              type="checkbox"
              role="switch"
              checked={item.available}
              onChange={(event) => update({ ...item, available: event.target.checked })}
            />
            <span>{ar ? 'متاح' : 'Available'}</span>
          </label>
          <label className="me-switch">
            <input
              type="checkbox"
              role="switch"
              checked={!!item.featured}
              onChange={(event) => update({ ...item, featured: event.target.checked })}
            />
            <span>
              {ar ? 'اختيار البيت' : 'House pick'}
              <small>
                {ar
                  ? 'بيظهر كبير في أول المنيو، في قالب House Picks بس.'
                  : 'Shown large at the top, in the House Picks template only.'}
              </small>
            </span>
          </label>
        </div>

        <OptionRows
          item={
            isNew && !draft.sizes?.length ? { ...draft, price: parsePrice(draftPrice) ?? 0 } : item
          }
          lang={lang}
          both={showOther}
          update={update}
        />
        <GroupRows item={item} lang={lang} both={showOther} update={update} />
        {!isNew && errorFor(`item-${item.id}-options`) && (
          <small className="me-error">{errorFor(`item-${item.id}-options`)}</small>
        )}
        <div className="me-tags" role="group" aria-label={ar ? 'علامات الصنف' : 'Item marks'}>
          {menuTags.map((tag) => {
            const on = !!item.tags?.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                className="me-chip"
                aria-pressed={on}
                onClick={() =>
                  update({
                    ...item,
                    tags: menuTags.filter((entry) =>
                      entry === tag ? !on : item.tags?.includes(entry),
                    ),
                  })
                }
              >
                {tagNames[tag][lang]}
              </button>
            );
          })}
        </div>

        {showDescription ? (
          <label className="me-field">
            <span>{ar ? 'الوصف' : 'Description'}</span>
            <textarea
              rows={3}
              maxLength={300}
              lang={lang}
              dir={ar ? 'rtl' : 'ltr'}
              value={item.description[lang]}
              onChange={(event) =>
                update({
                  ...item,
                  description: { ...item.description, [lang]: event.target.value },
                })
              }
            />
          </label>
        ) : (
          <button
            type="button"
            className="text-button me-more"
            onClick={() => setShowDescription(true)}
          >
            {ar ? '+ ضيف وصف' : '+ Add a description'}
          </button>
        )}
        {showOther ? (
          <fieldset className="me-other-language">
            <legend>{ar ? 'بالإنجليزي (اختياري)' : 'In Arabic (optional)'}</legend>
            <label className="me-field">
              <span>{ar ? 'الاسم' : 'Name'}</span>
              <input
                lang={other}
                dir={other === 'ar' ? 'rtl' : 'ltr'}
                maxLength={100}
                value={item.name[other]}
                onChange={(event) =>
                  update({ ...item, name: { ...item.name, [other]: event.target.value } })
                }
              />
            </label>
            <label className="me-field">
              <span>{ar ? 'الوصف' : 'Description'}</span>
              <textarea
                rows={2}
                maxLength={300}
                lang={other}
                dir={other === 'ar' ? 'rtl' : 'ltr'}
                value={item.description[other]}
                onChange={(event) =>
                  update({
                    ...item,
                    description: { ...item.description, [other]: event.target.value },
                  })
                }
              />
            </label>
          </fieldset>
        ) : (
          <button type="button" className="text-button me-more" onClick={() => setShowOther(true)}>
            {ar ? '+ الاسم بالإنجليزي' : '+ Name in Arabic'}
          </button>
        )}

        {showFacts ? (
          <fieldset className="me-other-language">
            <legend>{ar ? 'معلومات للزبون (اختياري)' : 'For the customer (optional)'}</legend>
            <div className="me-field-row">
              <label className="me-field">
                <span>{ar ? 'مدة الخدمة بالدقايق' : 'Service time (minutes)'}</span>
                <input
                  inputMode="numeric"
                  dir="ltr"
                  autoComplete="off"
                  placeholder={ar ? 'مثلاً 30' : 'e.g. 30'}
                  value={item.minutes ?? ''}
                  onChange={(event) =>
                    update({ ...item, minutes: whole(event.target.value, 1440) || undefined })
                  }
                />
              </label>
              <label className="me-field">
                <span>{ar ? 'السعرات' : 'Calories'}</span>
                <input
                  inputMode="numeric"
                  dir="ltr"
                  autoComplete="off"
                  placeholder={ar ? 'مثلاً 180' : 'e.g. 180'}
                  value={item.calories ?? ''}
                  onChange={(event) =>
                    update({ ...item, calories: whole(event.target.value, 9999) })
                  }
                />
              </label>
            </div>
            <div className="me-tags" role="group" aria-label={ar ? 'مسببات الحساسية' : 'Allergens'}>
              {menuAllergens.map((entry) => {
                const on = !!item.allergens?.includes(entry);
                const next = menuAllergens.filter((key) =>
                  key === entry ? !on : item.allergens?.includes(key),
                );
                return (
                  <button
                    key={entry}
                    type="button"
                    className="me-chip"
                    aria-pressed={on}
                    onClick={() => update({ ...item, allergens: next.length ? next : undefined })}
                  >
                    {allergenNames[entry][lang]}
                  </button>
                );
              })}
            </div>
          </fieldset>
        ) : (
          <button type="button" className="text-button me-more" onClick={() => setShowFacts(true)}>
            {ar ? '+ المدة والسعرات والحساسية' : '+ Time, calories and allergens'}
          </button>
        )}

        <footer className="me-sheet-foot">
          {isNew ? (
            <>
              <button type="submit" className="primary">
                {ar ? 'ضيف' : 'Add'}
              </button>
              <button type="button" className="secondary" onClick={() => add(true)}>
                {ar ? 'ضيف وكمّل' : 'Add and next'}
              </button>
            </>
          ) : (
            <>
              <button type="submit" className="primary">
                {ar ? 'تمام' : 'Done'}
              </button>
              <button
                type="button"
                className="text-button me-danger-text"
                onClick={() => {
                  removeItem(item.id);
                  close();
                }}
              >
                {ar ? 'احذف الصنف' : 'Delete item'}
              </button>
            </>
          )}
        </footer>
      </form>
    </dialog>
  );
}
