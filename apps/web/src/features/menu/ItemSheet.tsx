import { useEffect, useRef, useState } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type {
  MenuItem,
  MerchantMenu,
} from '../../../../../packages/contracts/src/merchant-menu.js';
import {
  menuText,
  parsePrice,
  priceInput,
  priceProblem,
  type MenuField,
} from '../merchant-menu-format.js';
import { PhotoPick, type PickedPhoto } from './PhotoPick.js';

export type SheetState =
  { mode: 'edit'; itemId: string } | { mode: 'new'; categoryId: string; itemId: string };
export type Upload = {
  status: 'uploading' | 'failed' | 'done';
  preview: string;
  base64: string;
  assetId?: string;
  error?: string;
};

const blank = () => ({ ar: '', en: '' });

export function ItemSheet({
  sheet,
  menu,
  lang,
  prices,
  upload,
  imageUrl,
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
  const [tried, setTried] = useState(false);
  const item = isNew ? draft : found?.item;
  const [showDescription, setShowDescription] = useState(
    () => !!item && !!(item.description.ar || item.description.en),
  );
  const [showOther, setShowOther] = useState(
    () => !!item && !!(item.name[other] || item.description[other]),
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
  const photo = item.image ? imageUrl(item.image) : upload?.preview;

  const add = (more: boolean) => {
    const cents = parsePrice(draftPrice);
    if (!menuText(draft.name, lang) || cents === undefined) {
      setTried(true);
      dialog.current
        ?.querySelector<HTMLInputElement>(
          !menuText(draft.name, lang) ? '[data-sheet-name]' : '[data-sheet-price]',
        )
        ?.focus();
      return;
    }
    addItem(
      categoryId,
      { ...draft, price: cents, image: upload?.assetId ?? draft.image ?? null },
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
        close();
      }}
    >
      <form
        method="dialog"
        className="me-sheet-body"
        onSubmit={(event) => {
          event.preventDefault();
          if (isNew) add(false);
          else close();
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
            onClick={close}
          >
            ×
          </button>
        </header>

        <div className="me-sheet-photo">
          {photo ? (
            <img src={photo} alt="" />
          ) : (
            <span className="me-sheet-photo-empty" aria-hidden="true">
              📷
            </span>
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
              onPicked={(picked) => {
                if (isNew) setDraft({ ...draft, image: null });
                else if (item.image) changeItem({ ...item, image: null });
                startUpload(item.id, picked);
              }}
            />
            {item.image && (
              <button
                type="button"
                className="text-button"
                onClick={() => update({ ...item, image: null })}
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
              value={priceText}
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
            {priceError && <small className="me-error">{priceError}</small>}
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
            <span>{ar ? 'صنف مميز (صورة كبيرة)' : 'Featured (large photo)'}</span>
          </label>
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
