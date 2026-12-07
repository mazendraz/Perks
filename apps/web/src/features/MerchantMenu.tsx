import { useEffect, useId, useState } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import type {
  MerchantMenu,
  MerchantMenuState,
  PublicMerchantMenu as PublicMenuPayload,
} from '../../../../packages/contracts/src/merchant-menu.js';
import { api, ApiError, errorText } from '../api.js';
import { formatPrice, menuText, parsePrice, priceInput } from './merchant-menu-format.js';
import './merchant-menu.css';

type Copy = MerchantMenu['title'];
type Item = MerchantMenu['categories'][number]['items'][number];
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
  const needle = query.trim().toLocaleLowerCase();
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
          ].some((value) => value.toLocaleLowerCase().includes(needle)),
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

function BilingualFields({
  label,
  value,
  update,
  long = false,
}: {
  label: string;
  value: Copy;
  update: (value: Copy) => void;
  long?: boolean;
}) {
  return (
    <div className="menu-translations">
      {(['ar', 'en'] as const).map((language) => (
        <label key={language}>
          <span>
            {label} · {language === 'ar' ? 'عربي' : 'English'}
          </span>
          {long ? (
            <textarea
              maxLength={300}
              rows={2}
              lang={language}
              dir={language === 'ar' ? 'rtl' : 'ltr'}
              value={value[language]}
              onChange={(event) => update({ ...value, [language]: event.target.value })}
            />
          ) : (
            <input
              maxLength={100}
              lang={language}
              dir={language === 'ar' ? 'rtl' : 'ltr'}
              value={value[language]}
              onChange={(event) => update({ ...value, [language]: event.target.value })}
            />
          )}
        </label>
      ))}
    </div>
  );
}

function PriceField({
  cents,
  lang,
  change,
}: {
  cents: number;
  lang: Language;
  change: (cents: number) => void;
}) {
  const [draft, setDraft] = useState(() => priceInput(cents));
  useEffect(() => {
    if (parsePrice(draft) !== cents) setDraft(priceInput(cents));
    // Only follow outside changes (such as loading a newer version), not every keystroke.
  }, [cents]);
  const invalid = draft.trim() !== '' && parsePrice(draft) === undefined;
  return (
    <label className="menu-price-field">
      <span>{lang === 'ar' ? 'السعر بالجنيه' : 'Price (EGP)'}</span>
      <input
        inputMode="decimal"
        dir="ltr"
        autoComplete="off"
        aria-invalid={invalid || undefined}
        value={draft}
        placeholder="49.50"
        onChange={(event) => {
          setDraft(event.target.value);
          const value = event.target.value.trim() === '' ? 0 : parsePrice(event.target.value);
          if (value !== undefined) change(value);
        }}
      />
      {invalid && (
        <small className="error-text">
          {lang === 'ar' ? 'اكتب السعر بالأرقام، زي 49.50' : 'Enter a price like 49.50'}
        </small>
      )}
    </label>
  );
}

const ownerPreviewPath = /^\/platform\/merchants\/[^/]+\/owner-view\/?$/;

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
  const [menu, setMenu] = useState(newMenu);
  const [state, setState] = useState<MerchantMenuState>();
  const [preview, setPreview] = useState<Language>(lang);
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, retry] = useState(0);
  const path = '/merchants/' + merchantId + '/menu';
  useEffect(() => {
    let active = true;
    void api<MerchantMenuState>(path, { timeoutMs: 12000 })
      .then((result) => {
        if (!active) return;
        setState(result);
        setMenu(result.menu ?? newMenu());
      })
      .catch((error: unknown) => {
        if (active) setProblem(errorText(error, lang));
      });
    return () => {
      active = false;
    };
  }, [path, attempt]);
  const dirty = !!state && JSON.stringify(menu) !== JSON.stringify(state.menu ?? newMenu());
  useEffect(() => {
    if (!dirty || readOnly) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty, readOnly]);

  async function save(action: 'save' | 'publish' | 'unpublish') {
    if (!state || busy) return;
    setProblem('');
    setStatus('');
    setConflict(false);
    if (
      action !== 'unpublish' &&
      (!menuText(menu.title, lang) ||
        menu.categories.some(
          (category) =>
            !menuText(category.name, lang) ||
            category.items.some((item) => !menuText(item.name, lang)),
        ))
    ) {
      setProblem(
        ar
          ? 'اكتب اسم للمنيو ولكل قسم وصنف، بالعربي أو بالإنجليزي.'
          : 'Name the menu, every category and every item, in Arabic or English.',
      );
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
      if (result.menu && action !== 'unpublish') setMenu(result.menu);
      setStatus(
        action === 'publish'
          ? ar
            ? 'اتنشر. الزباين بيشوفوا النسخة دي على نفس الرابط ونفس الـQR.'
            : 'Published. Customers now see this version at the same link and QR.'
          : action === 'save'
            ? ar
              ? 'المسودة اتحفظت. الزباين لسه شايفين آخر نسخة منشورة.'
              : 'Draft saved. Customers still see the last published version.'
            : ar
              ? 'اتلغى النشر. الرابط مقفول، والمسودة محفوظة عندك.'
              : 'Unpublished. The link is closed and your draft is kept.',
      );
    } catch (error) {
      if (error instanceof ApiError && error.code === 'REVISION_CONFLICT') {
        setConflict(true);
        setProblem(
          ar
            ? 'فيه نسخة أحدث من المنيو اتحفظت من مكان تاني. تعديلاتك هنا ما اتحفظتش، والنسخة المحفوظة زي ما هي.'
            : 'A newer version of this menu was saved elsewhere. Your changes here were not saved; the saved version is unchanged.',
        );
      } else setProblem(errorText(error, lang));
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

  const updateCategory = (updated: MerchantMenu['categories'][number]) =>
    setMenu({
      ...menu,
      categories: menu.categories.map((category) =>
        category.id === updated.id ? updated : category,
      ),
    });
  const qrPath = state.publicUrl
    ? '/api/v1/public/menus/' + state.publicUrl.split('/').pop() + '/qr'
    : '';
  const itemCount = menu.categories.reduce((total, entry) => total + entry.items.length, 0);
  const hasItems = itemCount > 0;
  return (
    <section className="panel menu-studio" aria-labelledby="menu-studio-title">
      <div className="section-heading">
        <div>
          <h2 id="menu-studio-title">{ar ? 'المنيو الرقمي' : 'Digital menu'}</h2>
          <p className="muted">
            {ar
              ? 'الزبون بيفتح المنيو من الـQR من غير حساب. الحفظ كمسودة ما بيغيّرش اللي الزباين شايفينه لحد ما تنشر.'
              : 'Customers open the menu from the QR without an account. Saving a draft does not change what customers see until you publish.'}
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
        {state.hasUnpublishedChanges && (
          <span className="badge menu-badge-pending">
            {ar ? 'مسودة محفوظة لسه متنشرتش' : 'Saved draft not yet published'}
          </span>
        )}
        {dirty && (
          <span className="badge menu-badge-dirty">
            {ar ? 'تعديلات غير محفوظة' : 'Unsaved changes'}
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
          </div>
        </div>
      )}
      <div className="menu-studio-columns">
        <fieldset disabled={busy || readOnly} className="menu-editor-fields">
          <legend>{ar ? 'بيانات المنيو' : 'Menu details'}</legend>
          <BilingualFields
            label={ar ? 'اسم المنيو' : 'Menu title'}
            value={menu.title}
            update={(title) => setMenu({ ...menu, title })}
          />
          <BilingualFields
            long
            label={ar ? 'وصف قصير' : 'Short description'}
            value={menu.description}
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
                      update={(name) => change({ ...item, name })}
                    />
                    <BilingualFields
                      long
                      label={ar ? 'وصف الصنف' : 'Item description'}
                      value={item.description}
                      update={(description) => change({ ...item, description })}
                    />
                    <div className="menu-item-row">
                      <PriceField
                        cents={item.price}
                        lang={lang}
                        change={(price) => change({ ...item, price })}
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
                        onClick={() =>
                          updateCategory({
                            ...category,
                            items: category.items.filter((entry) => entry.id !== item.id),
                          })
                        }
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
                  onClick={() =>
                    updateCategory({
                      ...category,
                      items: [
                        ...category.items,
                        {
                          id: crypto.randomUUID(),
                          name: blank(),
                          description: blank(),
                          price: 0,
                          available: true,
                        },
                      ],
                    })
                  }
                >
                  {ar ? '+ صنف' : '+ Item'}
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    setMenu({
                      ...menu,
                      categories: menu.categories.filter((entry) => entry.id !== category.id),
                    })
                  }
                >
                  {ar ? 'احذف القسم' : 'Remove category'}
                </button>
              </div>
            </fieldset>
          ))}
          <button
            type="button"
            className="secondary"
            disabled={menu.categories.length >= 20}
            onClick={() =>
              setMenu({
                ...menu,
                categories: [
                  ...menu.categories,
                  { id: crypto.randomUUID(), name: blank(), items: [] },
                ],
              })
            }
          >
            {ar ? '+ قسم جديد' : '+ New category'}
          </button>
          <div className="form-actions menu-actions">
            <button
              type="button"
              className="secondary"
              disabled={!dirty}
              onClick={() => void save('save')}
            >
              {ar ? 'احفظ المسودة' : 'Save draft'}
            </button>
            <button
              type="button"
              className="primary"
              disabled={!hasItems || (state.published && !state.hasUnpublishedChanges && !dirty)}
              onClick={() => void save('publish')}
            >
              {state.published
                ? ar
                  ? 'انشر التعديلات'
                  : 'Publish changes'
                : ar
                  ? 'انشر المنيو'
                  : 'Publish menu'}
            </button>
            {state.published && (
              <button type="button" className="text-button" onClick={() => void save('unpublish')}>
                {ar ? 'إلغاء النشر' : 'Unpublish'}
              </button>
            )}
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
