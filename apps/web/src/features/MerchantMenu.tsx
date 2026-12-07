import { useEffect, useId, useRef, useState } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import type {
  MerchantMenu,
  MerchantMenuState,
  PublicMerchantMenu as PublicMenuPayload,
} from '../../../../packages/contracts/src/merchant-menu.js';
import { api, ApiError, errorText } from '../api.js';
import {
  formatPrice,
  menuProblems,
  menuText,
  parsePrice,
  priceInput,
  sameMenu,
  searchKey,
  type MenuField,
} from './merchant-menu-format.js';
import './merchant-menu.css';

type Copy = MerchantMenu['title'];
type Category = MerchantMenu['categories'][number];
type Item = Category['items'][number];
const blank = (): Copy => ({ ar: '', en: '' });
const newMenu = (): MerchantMenu => ({
  title: blank(),
  description: blank(),
  layout: 'list',
  hero: 'centered',
  font: 'modern',
  categories: [],
});

/** The one menu view used by both the owner's live preview and the public QR page. */
export function MenuContent({
  menu,
  lang,
  shopName,
}: {
  menu: MerchantMenu;
  lang: Language;
  shopName: string;
}) {
  const ar = lang === 'ar';
  const [query, setQuery] = useState('');
  const categoryPrefix = useId();
  const needle = searchKey(query);
  const categories = menu.categories
    .map((category) => ({
      ...category,
      items: category.items.filter(
        (item) =>
          !needle ||
          [
            category.name.ar,
            category.name.en,
            item.name.ar,
            item.name.en,
            item.description.ar,
            item.description.en,
          ].some((value) => searchKey(value).includes(needle)),
      ),
    }))
    .filter((category) => category.items.length);
  const title = menuText(menu.title, lang);
  return (
    <article
      className={`merchant-menu menu-${menu.layout} hero-${menu.hero} font-${menu.font}`}
      lang={lang}
      dir={ar ? 'rtl' : 'ltr'}
    >
      <header className="menu-hero">
        {shopName && title !== shopName && (
          <p className="menu-shop" dir="auto">
            {shopName}
          </p>
        )}
        <h1 dir="auto">{title || shopName || (ar ? 'المنيو' : 'Menu')}</h1>
        {menuText(menu.description, lang) && <p>{menuText(menu.description, lang)}</p>}
      </header>
      <div className="menu-content">
        <label className="menu-search">
          <span>{ar ? 'ابحث في المنيو' : 'Search the menu'}</span>
          <input
            type="search"
            value={query}
            placeholder={ar ? 'اسم الصنف أو القسم' : 'Item or category name'}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {categories.length > 1 && (
          <nav aria-label={ar ? 'أقسام المنيو' : 'Menu categories'}>
            {categories.map((category) => (
              <a key={category.id} href={`#${categoryPrefix}-${category.id}`}>
                {menuText(category.name, lang)}
              </a>
            ))}
          </nav>
        )}
        {!categories.length && (
          <p className="menu-empty" role="status">
            {needle
              ? ar
                ? 'مفيش أصناف بالاسم ده.'
                : 'No matching items.'
              : ar
                ? 'لسه مفيش أصناف.'
                : 'No items yet.'}
          </p>
        )}
        {categories.map((category) => (
          <section key={category.id} id={`${categoryPrefix}-${category.id}`}>
            <h2>{menuText(category.name, lang)}</h2>
            <ul>
              {category.items.map((item) => (
                <li key={item.id} className={item.available ? undefined : 'unavailable'}>
                  <div className="menu-item-copy">
                    <h3>{menuText(item.name, lang)}</h3>
                    {menuText(item.description, lang) && <p>{menuText(item.description, lang)}</p>}
                    {!item.available && (
                      <small className="menu-unavailable">
                        {ar ? 'غير متاح حاليًا' : 'Currently unavailable'}
                      </small>
                    )}
                  </div>
                  <bdi className="menu-price">{formatPrice(item.price, lang)}</bdi>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </article>
  );
}

export function PublicMerchantMenu({ code }: { code: string }) {
  const [lang, setLang] = useState<Language>(() =>
    new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'ar',
  );
  const [data, setData] = useState<PublicMenuPayload | null>(null);
  const [failure, setFailure] = useState<number>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    void api<PublicMenuPayload>(
      '/public/menus/' + encodeURIComponent(code),
      { workspace: 'shared', timeoutMs: 12000 },
      false,
    )
      .then((result) => {
        if (active) setData(result);
      })
      .catch((error: unknown) => {
        if (active) setFailure(error instanceof ApiError ? error.status : 500);
      });
    return () => {
      active = false;
    };
  }, [code, attempt]);
  useEffect(() => {
    const root = document.documentElement;
    const previous = [root.lang, root.dir, document.title] as const;
    root.lang = lang;
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = data
      ? (menuText(data.menu.title, lang) || data.merchant.name) + ' · ' + data.merchant.name
      : 'Perks';
    const fallback = document.getElementById('browser-fallback');
    if (fallback) fallback.hidden = true;
    root.dataset.nuqtaReady = 'true';
    return () => {
      [root.lang, root.dir, document.title] = previous;
    };
  }, [lang, data]);
  const ar = lang === 'ar';
  const missing = failure === 404 || failure === 400 || failure === 422;
  return (
    <main className="public-merchant-menu" dir={ar ? 'rtl' : 'ltr'}>
      <div className="menu-toolbar menu-language">
        <button
          type="button"
          className="secondary small"
          lang={ar ? 'en' : 'ar'}
          onClick={() => setLang(ar ? 'en' : 'ar')}
        >
          {ar ? 'English' : 'العربية'}
        </button>
      </div>
      {data ? (
        <MenuContent menu={data.menu} lang={lang} shopName={data.merchant.name} />
      ) : failure !== undefined ? (
        <div role="alert" className="notice error">
          <p>
            {missing
              ? ar
                ? 'المنيو ده مش متاح دلوقتي.'
                : 'This menu is not available right now.'
              : ar
                ? 'تعذّر تحميل المنيو.'
                : 'The menu could not be loaded.'}
          </p>
          {!missing && (
            <button
              type="button"
              className="secondary small"
              onClick={() => {
                setFailure(undefined);
                retry(attempt + 1);
              }}
            >
              {ar ? 'حاول تاني' : 'Try again'}
            </button>
          )}
        </div>
      ) : (
        <p role="status">{ar ? 'المنيو بيتحمّل…' : 'Loading menu…'}</p>
      )}
    </main>
  );
}

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <small id={id} className="menu-field-error">
      {message}
    </small>
  ) : null;
}

function BilingualFields({
  label,
  value,
  update,
  lang,
  field,
  error,
  long = false,
}: {
  label: string;
  value: Copy;
  update: (value: Copy) => void;
  lang: Language;
  field?: MenuField;
  error?: string;
  long?: boolean;
}) {
  const errorId = useId();
  return (
    <div className="menu-translations">
      {(['ar', 'en'] as const).map((language) => {
        const shared = {
          lang: language,
          dir: language === 'ar' ? 'rtl' : 'ltr',
          value: value[language],
          // The box in the dashboard's language is the one an error points at.
          'data-field': language === lang ? field : undefined,
          'aria-invalid': error ? true : undefined,
          'aria-describedby': error ? errorId : undefined,
        } as const;
        return (
          <label key={language}>
            <span>
              {label} · {language === 'ar' ? 'عربي' : 'English'}
            </span>
            {long ? (
              <textarea
                {...shared}
                maxLength={300}
                rows={2}
                onChange={(event) => update({ ...value, [language]: event.target.value })}
              />
            ) : (
              <input
                {...shared}
                maxLength={100}
                onChange={(event) => update({ ...value, [language]: event.target.value })}
              />
            )}
          </label>
        );
      })}
      <FieldError id={errorId} message={error} />
    </div>
  );
}

function PriceField({
  value,
  field,
  error,
  lang,
  type,
  done,
}: {
  value: string;
  field: MenuField;
  error?: string;
  lang: Language;
  type: (value: string) => void;
  done: () => void;
}) {
  const errorId = useId();
  return (
    <div className="menu-price-field">
      <label>
        <span>{lang === 'ar' ? 'السعر بالجنيه' : 'Price (EGP)'}</span>
        <input
          inputMode="decimal"
          dir="ltr"
          autoComplete="off"
          data-field={field}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          value={value}
          placeholder={lang === 'ar' ? 'مثلاً 45' : 'e.g. 45'}
          onChange={(event) => type(event.target.value)}
          onBlur={done}
        />
      </label>
      <FieldError id={errorId} message={error} />
    </div>
  );
}

const ownerPreviewPath = /^\/platform\/merchants\/[^/]+\/owner-view\/?$/;
/** Typed price text, only for boxes that don't simply show the item's saved price. */
type Prices = Record<string, string>;
/** Unsaved edits kept on this device, so leaving the tab (or a failed save) loses nothing. */
type Backup = { revision: number; menu: MerchantMenu; prices: Prices };
type Removed =
  | { kind: 'item'; categoryId: string; index: number; item: Item; name: string }
  | { kind: 'category'; index: number; category: Category; name: string };
type Autosave = 'idle' | 'saving' | 'saved' | 'failed';

function readBackup(key: string): Backup | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Backup> | null;
    if (
      value &&
      typeof value.revision === 'number' &&
      Array.isArray(value.menu?.categories) &&
      value.prices &&
      typeof value.prices === 'object'
    )
      return value as Backup;
  } catch {
    // A broken backup is no backup.
  }
  return undefined;
}
function writeBackup(key: string, backup: Backup | undefined) {
  try {
    if (backup) localStorage.setItem(key, JSON.stringify(backup));
    else localStorage.removeItem(key);
  } catch {
    // Private mode or a full disk: the server autosave still runs.
  }
}

export function MerchantMenuEditor({
  merchantId,
  shopName,
  lang,
}: {
  merchantId: string;
  shopName: string;
  lang: Language;
}) {
  const ar = lang === 'ar';
  const readOnly = ownerPreviewPath.test(location.pathname);
  const backupKey = 'perks.menu-draft.' + merchantId;
  const root = useRef<HTMLElement>(null);
  const [menu, setMenu] = useState(newMenu);
  const [prices, setPrices] = useState<Prices>({});
  const [state, setState] = useState<MerchantMenuState>();
  const [preview, setPreview] = useState<Language>(lang);
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, retry] = useState(0);
  const [autosave, setAutosave] = useState<Autosave>('idle');
  const [failedEdit, setFailedEdit] = useState<{ menu: MerchantMenu; prices: Prices }>();
  const [saveError, setSaveError] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [focusField, setFocusField] = useState<MenuField>();
  const [removed, setRemoved] = useState<Removed>();
  const [confirming, setConfirming] = useState<string>();
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);
  const [restored, setRestored] = useState(false);
  const [olderBackup, setOlderBackup] = useState<Backup>();
  const path = '/merchants/' + merchantId + '/menu';

  useEffect(() => {
    let active = true;
    void api<MerchantMenuState>(path, { timeoutMs: 12000 })
      .then((result) => {
        if (!active) return;
        const saved = result.menu ?? newMenu();
        const backup = readOnly ? undefined : readBackup(backupKey);
        setState(result);
        setShowErrors(false);
        if (backup && backup.revision === result.revision) {
          // Nothing was saved since these edits: they simply continue.
          setMenu(backup.menu);
          setPrices(backup.prices);
          setRestored(!sameMenu(backup.menu, saved) || Object.keys(backup.prices).length > 0);
        } else {
          setMenu(saved);
          setPrices({});
          if (backup && !sameMenu(backup.menu, saved)) setOlderBackup(backup);
        }
      })
      .catch((error: unknown) => {
        if (active) setProblem(errorText(error, lang));
      });
    return () => {
      active = false;
    };
  }, [path, attempt]);

  const saved = state?.menu ?? newMenu();
  const problems = menuProblems(menu, prices, lang);
  const errorFor = (field: MenuField, itemId?: string) => {
    const found = problems.find((entry) => entry.field === field);
    if (!found) return undefined;
    // A half-typed price is flagged at once; empty boxes only once the owner tries to publish.
    if (showErrors || (itemId && (prices[itemId] ?? '').trim())) return found.message;
    return undefined;
  };
  const pricePending = problems.some((entry) => entry.field.endsWith('-price'));
  const dirty = !!state && (!sameMenu(menu, saved) || pricePending);
  const blocked = problems.length > 0;

  useEffect(() => {
    if (!dirty || readOnly) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty, readOnly]);

  // Keep a copy on this device on every change, and drop it once the server has everything.
  useEffect(() => {
    if (!state || readOnly || olderBackup) return;
    writeBackup(backupKey, dirty ? { revision: state.revision, menu, prices } : undefined);
  }, [state, menu, prices, dirty, readOnly, olderBackup]);

  // Save the draft by itself a moment after the owner stops typing.
  const failedThisEdit = failedEdit?.menu === menu && failedEdit.prices === prices;
  useEffect(() => {
    if (!state || readOnly || !dirty || blocked || busy || conflict || olderBackup) return;
    if (autosave === 'saving' || failedThisEdit) return;
    const timer = setTimeout(() => void saveDraft(), 1200);
    return () => clearTimeout(timer);
  });

  useEffect(() => {
    if (!focusField) return;
    const input = root.current?.querySelector<HTMLElement>(`[data-field="${focusField}"]`);
    input?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    input?.focus({ preventScroll: true });
    setFocusField(undefined);
  }, [focusField]);

  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => setRemoved(undefined), 15000);
    return () => clearTimeout(timer);
  }, [removed]);

  function conflictFound() {
    setConflict(true);
    setProblem(
      ar
        ? 'فيه نسخة أحدث من المنيو اتحفظت من مكان تاني. تعديلاتك هنا محفوظة على الجهاز ده بس لحد ما تحمّل أحدث نسخة.'
        : 'A newer version of this menu was saved elsewhere. Your edits here are kept on this device until you load the latest version.',
    );
  }

  async function saveDraft() {
    if (!state) return;
    const sent = { menu, prices };
    setAutosave('saving');
    setSaveError('');
    try {
      const result = await api<MerchantMenuState>(path, {
        method: 'PUT',
        revision: state.revision,
        timeoutMs: 12000,
        body: { action: 'save', menu: sent.menu },
      });
      // The editor keeps what the owner is typing; only the saved copy moves forward.
      setState(result);
      setAutosave('saved');
      setFailedEdit(undefined);
      setRestored(false);
    } catch (error) {
      setAutosave('failed');
      setFailedEdit(sent);
      if (error instanceof ApiError && error.code === 'REVISION_CONFLICT') conflictFound();
      else setSaveError(errorText(error, lang));
    }
  }

  function showProblems() {
    setShowErrors(true);
    if (problems[0]) setFocusField(problems[0].field);
  }

  async function act(action: 'publish' | 'unpublish') {
    if (!state || busy) return;
    setProblem('');
    setStatus('');
    if (action === 'publish' && blocked) {
      showProblems();
      return;
    }
    setBusy(true);
    try {
      const result = await api<MerchantMenuState>(path, {
        method: 'PUT',
        revision: state.revision,
        timeoutMs: 12000,
        body: action === 'unpublish' ? { action } : { action, menu },
      });
      setState(result);
      setConfirmUnpublish(false);
      setStatus(
        action === 'publish'
          ? ar
            ? 'اتنشر. الزباين بيشوفوا النسخة دي على نفس الرابط ونفس الـQR.'
            : 'Published. Customers now see this version at the same link and QR.'
          : ar
            ? 'اتلغى النشر. الرابط مقفول، والمسودة محفوظة عندك.'
            : 'Unpublished. The link is closed and your draft is kept.',
      );
    } catch (error) {
      if (error instanceof ApiError && error.code === 'REVISION_CONFLICT') conflictFound();
      else setProblem(errorText(error, lang));
    } finally {
      setBusy(false);
    }
  }

  if (!state)
    return (
      <section className="panel">
        {problem ? (
          <div className="notice error" role="alert">
            <p>{problem}</p>
            <button
              type="button"
              className="secondary small"
              onClick={() => {
                setProblem('');
                retry(attempt + 1);
              }}
            >
              {ar ? 'حاول تاني' : 'Try again'}
            </button>
          </div>
        ) : (
          <p role="status">{ar ? 'المنيو بيتحمّل…' : 'Loading menu…'}</p>
        )}
      </section>
    );

  const updateCategory = (updated: Category) =>
    setMenu({
      ...menu,
      categories: menu.categories.map((category) =>
        category.id === updated.id ? updated : category,
      ),
    });
  const typePrice = (category: Category, item: Item, text: string) => {
    setPrices({ ...prices, [item.id]: text });
    const cents = parsePrice(text);
    if (cents !== undefined && cents !== item.price)
      updateCategory({
        ...category,
        items: category.items.map((entry) =>
          entry.id === item.id ? { ...item, price: cents } : entry,
        ),
      });
  };
  // Once a price reads well, show it the way it was saved: "٤٥" becomes "45".
  const tidyPrice = (item: Item) => {
    const typed = prices[item.id];
    if (typed !== undefined && parsePrice(typed) === item.price) {
      const rest = { ...prices };
      delete rest[item.id];
      setPrices(rest);
    }
  };
  const removeItem = (category: Category, item: Item, index: number) => {
    updateCategory({ ...category, items: category.items.filter((entry) => entry.id !== item.id) });
    setRemoved({
      kind: 'item',
      categoryId: category.id,
      index,
      item,
      name: menuText(item.name, lang) || (ar ? 'الصنف' : 'the item'),
    });
  };
  const removeCategory = (category: Category, index: number) => {
    setConfirming(undefined);
    setMenu({ ...menu, categories: menu.categories.filter((entry) => entry.id !== category.id) });
    setRemoved({
      kind: 'category',
      index,
      category,
      name: menuText(category.name, lang) || (ar ? 'القسم' : 'the category'),
    });
  };
  const undo = () => {
    if (!removed) return;
    if (removed.kind === 'category') {
      const categories = [...menu.categories];
      categories.splice(Math.min(removed.index, categories.length), 0, removed.category);
      setMenu({ ...menu, categories });
    } else {
      const category = menu.categories.find((entry) => entry.id === removed.categoryId);
      if (category) {
        const items = [...category.items];
        items.splice(Math.min(removed.index, items.length), 0, removed.item);
        updateCategory({ ...category, items });
      }
    }
    setRemoved(undefined);
  };
  const qrPath = state.publicUrl
    ? '/api/v1/public/menus/' + state.publicUrl.split('/').pop() + '/qr'
    : '';
  const itemCount = menu.categories.reduce((total, entry) => total + entry.items.length, 0);
  const hasItems = itemCount > 0;
  const undoCategory =
    removed?.kind === 'item'
      ? menu.categories.find((entry) => entry.id === removed.categoryId)
      : undefined;
  const canUndo = removed
    ? removed.kind === 'category'
      ? menu.categories.length < 20 && itemCount + removed.category.items.length <= 240
      : !!undoCategory && undoCategory.items.length < 40 && itemCount < 240
    : false;

  const saveLine = readOnly ? null : autosave === 'saving' ? (
    <span className="menu-save-state">{ar ? 'بيتحفظ…' : 'Saving…'}</span>
  ) : dirty && blocked ? (
    <span className="menu-save-state menu-save-blocked">
      {ar
        ? `ماتحفظش لسه: ${problems.length === 1 ? 'حاجة ناقصة' : problems.length + ' حاجات ناقصة'}.`
        : `Not saved yet: ${problems.length === 1 ? '1 thing needs' : problems.length + ' things need'} fixing.`}{' '}
      <button type="button" className="text-button" onClick={showProblems}>
        {ar ? 'وريني' : 'Show me'}
      </button>
    </span>
  ) : autosave === 'failed' && failedThisEdit && !conflict ? (
    <span className="menu-save-state menu-save-blocked" role="alert">
      {(ar
        ? 'ماتحفظش على السيرفر، بس محفوظ على الجهاز ده. '
        : 'Not saved to the server, but kept on this device. ') + saveError}{' '}
      <button
        type="button"
        className="text-button"
        onClick={() => {
          setFailedEdit(undefined);
          void saveDraft();
        }}
      >
        {ar ? 'جرّب تاني' : 'Try again'}
      </button>
    </span>
  ) : dirty ? (
    <span className="menu-save-state">{ar ? 'هيتحفظ لوحده…' : 'Saving shortly…'}</span>
  ) : state.menu ? (
    <span className="menu-save-state menu-save-done">{ar ? 'اتحفظ ✓' : 'Saved ✓'}</span>
  ) : null;

  return (
    <section ref={root} className="panel menu-studio" aria-labelledby="menu-studio-title">
      <div className="section-heading">
        <div>
          <h2 id="menu-studio-title">{ar ? 'المنيو الرقمي' : 'Digital menu'}</h2>
          <p className="muted">
            {ar
              ? 'الزبون بيفتح المنيو من الـQR من غير حساب. تعديلاتك بتتحفظ لوحدها كمسودة، والزباين مش بيشوفوها غير لما تنشر.'
              : 'Customers open the menu from the QR without an account. Your edits save by themselves as a draft; customers only see them once you publish.'}
          </p>
        </div>
      </div>
      <div className="menu-state" aria-live="polite" data-testid="menu-state">
        <span className={'badge ' + (state.published ? 'menu-badge-live' : 'menu-badge-off')}>
          {state.published
            ? ar
              ? 'منشور للزباين'
              : 'Live for customers'
            : ar
              ? 'مش منشور'
              : 'Not published'}
        </span>
        {state.menu && !state.hasUnpublishedChanges && state.published && !dirty && (
          <span className="badge">{ar ? 'المسودة = المنشور' : 'Draft matches live'}</span>
        )}
        {state.hasUnpublishedChanges && !dirty && (
          <span className="badge menu-badge-pending">
            {ar ? 'تعديلات محفوظة لسه متنشرتش' : 'Saved changes not yet published'}
          </span>
        )}
        {dirty && (
          <span className="badge menu-badge-dirty">
            {ar ? 'تعديلات لسه ماتحفظتش' : 'Changes not saved yet'}
          </span>
        )}
      </div>
      {readOnly && (
        <p className="notice" role="note">
          {ar
            ? 'معاينة الإدارة للقراءة بس. الحفظ والنشر من حساب صاحب المحل.'
            : 'Admin preview is read-only. Saving and publishing happen from the owner account.'}
        </p>
      )}
      {restored && (
        <p className="notice" role="status">
          {ar
            ? 'رجّعنا التعديلات اللي ماكانتش اتحفظت لما خرجت من الصفحة.'
            : 'We brought back the edits that weren’t saved when you left this page.'}
        </p>
      )}
      {olderBackup && (
        <div className="notice" role="alert">
          <p>
            {ar
              ? 'عندك تعديلات على الجهاز ده ماتحفظتش، بس المنيو اتغيرت من مكان تاني من ساعتها. لو رجّعتها هتحل محل النسخة المحفوظة.'
              : 'This device has edits that weren’t saved, but the menu changed elsewhere since. Bringing them back replaces the saved version.'}
          </p>
          <div className="menu-toolbar">
            <button
              type="button"
              className="secondary small"
              onClick={() => {
                setMenu(olderBackup.menu);
                setPrices(olderBackup.prices);
                setOlderBackup(undefined);
              }}
            >
              {ar ? 'رجّع تعديلاتي' : 'Bring my edits back'}
            </button>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                writeBackup(backupKey, undefined);
                setOlderBackup(undefined);
              }}
            >
              {ar ? 'امسحها' : 'Discard them'}
            </button>
          </div>
        </div>
      )}
      {state.publicUrl && state.published && (
        <div className="menu-share">
          <img src={qrPath} alt={ar ? 'QR المنيو' : 'Menu QR code'} width={120} height={120} />
          <div>
            <p className="muted">{ar ? 'رابط المنيو' : 'Menu link'}</p>
            <bdi className="url-box" dir="ltr">
              {state.publicUrl}
            </bdi>
            <div className="menu-toolbar">
              <a
                className="secondary small"
                href={state.publicUrl}
                target="_blank"
                rel="noreferrer"
              >
                {ar ? 'افتح المنيو' : 'Open menu'}
              </a>
              <a className="secondary small" href={qrPath} download="perks-menu-qr.png">
                {ar ? 'نزّل الـQR' : 'Download QR'}
              </a>
            </div>
            {!readOnly &&
              (confirmUnpublish ? (
                <p className="menu-confirm" role="group">
                  <span>
                    {ar
                      ? 'الرابط والـQR هيتقفلوا للزباين. متأكد؟'
                      : 'The link and QR will close for customers. Sure?'}
                  </span>
                  <button
                    type="button"
                    className="danger small"
                    disabled={busy}
                    onClick={() => void act('unpublish')}
                  >
                    {ar ? 'ألغي النشر' : 'Unpublish'}
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setConfirmUnpublish(false)}
                  >
                    {ar ? 'لأ' : 'Cancel'}
                  </button>
                </p>
              ) : (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setConfirmUnpublish(true)}
                >
                  {ar ? 'إلغاء النشر' : 'Unpublish'}
                </button>
              ))}
          </div>
        </div>
      )}
      <div className="menu-studio-columns">
        <fieldset disabled={busy || readOnly} className="menu-editor-fields">
          <legend>{ar ? 'بيانات المنيو' : 'Menu details'}</legend>
          <BilingualFields
            label={ar ? 'اسم المنيو' : 'Menu title'}
            value={menu.title}
            lang={lang}
            field="title"
            error={errorFor('title')}
            update={(title) => setMenu({ ...menu, title })}
          />
          <BilingualFields
            long
            label={ar ? 'وصف قصير' : 'Short description'}
            value={menu.description}
            lang={lang}
            update={(description) => setMenu({ ...menu, description })}
          />
          <div className="menu-look">
            <label>
              <span>{ar ? 'القالب' : 'Template'}</span>
              <select
                value={menu.layout}
                onChange={(event) =>
                  setMenu({ ...menu, layout: event.target.value as MerchantMenu['layout'] })
                }
              >
                <option value="list">{ar ? 'قائمة' : 'List'}</option>
                <option value="grid">{ar ? 'كروت' : 'Cards'}</option>
                <option value="editorial">{ar ? 'مجلة' : 'Editorial'}</option>
              </select>
            </label>
            <label>
              <span>{ar ? 'الواجهة' : 'Header'}</span>
              <select
                value={menu.hero}
                onChange={(event) =>
                  setMenu({ ...menu, hero: event.target.value as MerchantMenu['hero'] })
                }
              >
                <option value="compact">{ar ? 'مختصرة' : 'Compact'}</option>
                <option value="centered">{ar ? 'كبيرة في النص' : 'Large, centered'}</option>
              </select>
            </label>
            <label>
              <span>{ar ? 'الخط' : 'Font'}</span>
              <select
                value={menu.font}
                onChange={(event) =>
                  setMenu({ ...menu, font: event.target.value as MerchantMenu['font'] })
                }
              >
                <option value="modern">{ar ? 'حديث' : 'Modern'}</option>
                <option value="classic">{ar ? 'كلاسيكي' : 'Classic'}</option>
              </select>
            </label>
          </div>
          {menu.categories.map((category, index) => (
            <fieldset key={category.id} className="menu-category-fields">
              <legend>
                {menuText(category.name, lang) || (ar ? 'قسم' : 'Category') + ' ' + (index + 1)}
              </legend>
              <BilingualFields
                label={ar ? 'اسم القسم' : 'Category name'}
                value={category.name}
                lang={lang}
                field={`category-${category.id}-name`}
                error={errorFor(`category-${category.id}-name`)}
                update={(name) => updateCategory({ ...category, name })}
              />
              {category.items.map((item, itemIndex) => {
                const change = (updated: Item) =>
                  updateCategory({
                    ...category,
                    items: category.items.map((entry) => (entry.id === item.id ? updated : entry)),
                  });
                return (
                  <fieldset key={item.id} className="menu-item-fields">
                    <legend>
                      {menuText(item.name, lang) || (ar ? 'صنف' : 'Item') + ' ' + (itemIndex + 1)}
                    </legend>
                    <BilingualFields
                      label={ar ? 'اسم الصنف' : 'Item name'}
                      value={item.name}
                      lang={lang}
                      field={`item-${item.id}-name`}
                      error={errorFor(`item-${item.id}-name`)}
                      update={(name) => change({ ...item, name })}
                    />
                    <BilingualFields
                      long
                      label={ar ? 'وصف الصنف' : 'Item description'}
                      value={item.description}
                      lang={lang}
                      update={(description) => change({ ...item, description })}
                    />
                    <div className="menu-item-row">
                      <PriceField
                        value={prices[item.id] ?? priceInput(item.price)}
                        field={`item-${item.id}-price`}
                        error={errorFor(`item-${item.id}-price`, item.id)}
                        lang={lang}
                        type={(text) => typePrice(category, item, text)}
                        done={() => tidyPrice(item)}
                      />
                      <label className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={item.available}
                          onChange={(event) => change({ ...item, available: event.target.checked })}
                        />
                        <span>{ar ? 'متاح' : 'Available'}</span>
                      </label>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => removeItem(category, item, itemIndex)}
                      >
                        {ar ? 'احذف الصنف' : 'Remove item'}
                      </button>
                    </div>
                  </fieldset>
                );
              })}
              <div className="menu-toolbar">
                <button
                  type="button"
                  className="secondary small"
                  disabled={category.items.length >= 40 || itemCount >= 240}
                  onClick={() => {
                    const id = crypto.randomUUID();
                    updateCategory({
                      ...category,
                      items: [
                        ...category.items,
                        { id, name: blank(), description: blank(), price: 0, available: true },
                      ],
                    });
                    // A new item has no price until one is typed: an empty box is never saved as 0.
                    setPrices({ ...prices, [id]: '' });
                    setFocusField(`item-${id}-name`);
                  }}
                >
                  {ar ? '+ صنف' : '+ Item'}
                </button>
                {confirming === category.id ? (
                  <span className="menu-confirm" role="group">
                    <span>
                      {ar
                        ? `هيتحذف القسم ومعاه ${category.items.length} ${category.items.length === 1 ? 'صنف' : 'أصناف'}.`
                        : `This deletes the category and its ${category.items.length} item${category.items.length === 1 ? '' : 's'}.`}
                    </span>
                    <button
                      type="button"
                      className="danger small"
                      onClick={() => removeCategory(category, index)}
                    >
                      {ar ? 'احذف القسم' : 'Delete category'}
                    </button>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setConfirming(undefined)}
                    >
                      {ar ? 'لأ' : 'Cancel'}
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() =>
                      category.items.length
                        ? setConfirming(category.id)
                        : removeCategory(category, index)
                    }
                  >
                    {ar ? 'احذف القسم' : 'Remove category'}
                  </button>
                )}
              </div>
            </fieldset>
          ))}
          <button
            type="button"
            className="secondary"
            disabled={menu.categories.length >= 20}
            onClick={() => {
              const id = crypto.randomUUID();
              setMenu({
                ...menu,
                categories: [...menu.categories, { id, name: blank(), items: [] }],
              });
              setFocusField(`category-${id}-name`);
            }}
          >
            {ar ? '+ قسم جديد' : '+ New category'}
          </button>
          <div className="form-actions menu-actions">
            {removed && (
              <p className="menu-undo" role="status">
                <span>{ar ? `اتحذف «${removed.name}».` : `Deleted “${removed.name}”.`}</span>
                {canUndo && (
                  <button type="button" className="secondary small" onClick={undo}>
                    {ar ? 'تراجع' : 'Undo'}
                  </button>
                )}
              </p>
            )}
            {showErrors && blocked && (
              <div className="menu-problems" role="alert">
                <ul>
                  {problems.slice(0, 3).map((entry) => (
                    <li key={entry.field}>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => setFocusField(entry.field)}
                      >
                        {entry.summary}
                      </button>
                    </li>
                  ))}
                </ul>
                {problems.length > 3 && (
                  <p>{ar ? `و${problems.length - 3} كمان.` : `And ${problems.length - 3} more.`}</p>
                )}
              </div>
            )}
            {problem && (
              <div className="notice error" role="alert">
                <p>{problem}</p>
                {conflict && (
                  <button
                    type="button"
                    className="secondary small"
                    onClick={() => {
                      setProblem('');
                      setConflict(false);
                      setAutosave('idle');
                      setFailedEdit(undefined);
                      setState(undefined);
                      retry(attempt + 1);
                    }}
                  >
                    {ar ? 'حمّل أحدث نسخة' : 'Load the latest version'}
                  </button>
                )}
              </div>
            )}
            {status && (
              <p className="notice success" role="status">
                {status}
              </p>
            )}
            <div className="menu-actions-row">
              {saveLine}
              <button
                type="button"
                className="primary"
                disabled={!hasItems || (state.published && !state.hasUnpublishedChanges && !dirty)}
                onClick={() => void act('publish')}
              >
                {state.published
                  ? ar
                    ? 'انشر التعديلات'
                    : 'Publish changes'
                  : ar
                    ? 'انشر المنيو'
                    : 'Publish menu'}
              </button>
            </div>
          </div>
        </fieldset>
        <aside className="menu-studio-preview" aria-label={ar ? 'معاينة' : 'Preview'}>
          <div className="menu-toolbar">
            <h3>{ar ? 'معاينة زي ما الزبون هيشوفها' : 'Preview as customers see it'}</h3>
            <button
              type="button"
              className="secondary small"
              lang={preview === 'ar' ? 'en' : 'ar'}
              onClick={() => setPreview(preview === 'ar' ? 'en' : 'ar')}
            >
              {preview === 'ar' ? 'English' : 'العربية'}
            </button>
          </div>
          <div className="menu-phone">
            <MenuContent menu={menu} lang={preview} shopName={shopName} />
          </div>
        </aside>
      </div>
    </section>
  );
}
