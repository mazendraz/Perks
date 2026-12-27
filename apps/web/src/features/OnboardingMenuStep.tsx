import { useMemo, useState, type FormEvent } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import type { MerchantMenu } from '../../../../packages/contracts/src/merchant-menu.js';
import type {
  MerchantOnboardingSetup,
  ShopType,
} from '../../../../packages/contracts/src/merchant-onboarding.js';
import { api, errorText } from '../api.js';
import { clearInvalid, markInvalid, revealField } from '../form-messages.js';
import { MenuView } from './menu/MenuView.js';
import { sampleImages, withSampleItems } from './menu/menu-sample.js';
import { TemplateChoice } from './menu/TemplateChoice.js';
import { useStepDraft } from './step-draft.js';
import { shopSuggestions } from './onboarding-suggestions.js';

const MAX_ITEMS = 5;
type Row = { name: string; price: string };
type DraftLike = {
  id: string;
  revision: number;
  logo_id?: string | null;
  details: {
    name?: string;
    setup?: MerchantOnboardingSetup;
    shopType?: ShopType;
    menu?: MerchantMenu;
  };
};

/** Prices are typed in pounds; the menu keeps piastres. */
const toMinor = (value: string) => {
  const latin = value.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(',', '.');
  const n = Number(latin);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
};
const toPounds = (minor: number) => String(minor % 100 ? (minor / 100).toFixed(2) : minor / 100);

/**
 * The sign-up's menu: a template and a few items, with the real customer menu as the preview.
 * Photos, choices and offers come later in the menu editor.
 */
export function OnboardingMenuStep({
  draft,
  lang,
  endpoint,
  ordering,
  onSaved,
}: {
  draft: DraftLike;
  lang: Language;
  endpoint: string;
  /** Whether the menu picked so far takes orders. */
  ordering: boolean;
  onSaved: (draft: never) => void;
}) {
  const ar = lang === 'ar';
  const type: ShopType = draft.details.shopType ?? 'other';
  const suggestion = shopSuggestions[type];
  const saved = draft.details.menu;
  const [typed, setTyped, forget] = useStepDraft('menu:' + draft.id, () => {
    const items = saved?.categories[0]?.items ?? [];
    const filled = items.map((item) => ({
      name: item.name.ar || item.name.en,
      price: toPounds(item.price),
    }));
    return {
      layout: (saved?.layout ?? suggestion.layout) as MerchantMenu['layout'],
      rows: (filled.length ? filled : [{ name: '', price: '' }]) as Row[],
    };
  });
  const { layout, rows } = typed;
  const setLayout = (next: MerchantMenu['layout']) => setTyped((now) => ({ ...now, layout: next }));
  const setRows = (next: Row[]) => setTyped({ ...typed, rows: next });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [ids] = useState(() => ({
    category: saved?.categories[0]?.id ?? crypto.randomUUID(),
    items: Array.from(
      { length: MAX_ITEMS },
      (_, at) => saved?.categories[0]?.items[at]?.id ?? crypto.randomUUID(),
    ),
  }));

  const filled = rows.filter(
    (row) => row.name.trim() && Number.isFinite(toMinor(row.price)) && row.price.trim(),
  );
  // A row half filled in is asked about, never dropped quietly.
  const badPrice = rows.some(
    (row) => row.name.trim() && (!row.price.trim() || !Number.isFinite(toMinor(row.price))),
  );
  const noName = rows.some((row) => !row.name.trim() && row.price.trim());
  const menu: MerchantMenu = {
    title: { ar: (draft.details.name ?? '').slice(0, 100), en: '' },
    description: { ar: '', en: '' },
    layout,
    hero: 'centered',
    categories: [
      {
        id: ids.category,
        name: { ar: suggestion.section.ar, en: suggestion.section.en },
        items: filled.map((row, at) => ({
          id: ids.items[at]!,
          name: { ar: row.name.trim().slice(0, 100), en: '' },
          description: { ar: '', en: '' },
          price: toMinor(row.price),
          available: true,
        })),
      },
    ],
  };
  const setup = draft.details.setup;
  const brand = {
    name: draft.details.name ?? '',
    logoAssetId: null,
    primary: setup?.cardColor ?? '#234d40',
    accent: setup?.accentColor ?? '#ddd3a7',
    surface: setup?.surfaceColor ?? '#f5f1e7',
    font: 'cairo' as const,
  };
  const logoUrl = draft.logo_id
    ? `/api/v1/merchant-onboarding/draft/${draft.id}/logo?v=${draft.logo_id}`
    : null;

  // Always the sample items: the owner's first ones have no photos to show a template with. Kept
  // between keystrokes, as each thumbnail is a whole menu.
  const templates = useMemo(
    () => (
      <TemplateChoice
        menu={menu}
        onChange={setLayout}
        lang={lang}
        brand={brand}
        imageUrl={(id) => sampleImages[id] ?? ''}
        logoUrl={logoUrl}
        hasItems={false}
        ordering={ordering}
      />
    ),
    [layout, lang, draft, ordering],
  );

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (badPrice || noName) {
      // The first half-filled row: the box that is wrong, with the reason under it.
      const at = rows.findIndex((row) =>
        row.name.trim()
          ? !row.price.trim() || !Number.isFinite(toMinor(row.price))
          : !!row.price.trim(),
      );
      const boxes = event.currentTarget.querySelectorAll('.onboarding-menu-items li')[at]!;
      const box = boxes.querySelectorAll('input')[rows[at]!.name.trim() ? 1 : 0]!;
      markInvalid(
        box,
        !rows[at]!.name.trim()
          ? ar
            ? 'اكتب اسم الصنف.'
            : 'Enter the item’s name.'
          : rows[at]!.price.trim()
            ? ar
              ? 'اكتب السعر بالأرقام.'
              : 'Enter the price as a number.'
            : ar
              ? 'اكتب سعر الصنف.'
              : 'Enter the item’s price.',
      );
      revealField(box);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ draft: never }>(endpoint, {
        method: 'PATCH',
        body: { name: draft.details.name, revision: draft.revision, menu },
      });
      forget();
      onSaved(result.draft);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  const useSamples = () =>
    setRows(
      suggestion.samples.map((sample) => ({
        name: ar ? sample.ar : sample.en,
        price: toPounds(sample.price),
      })),
    );

  return (
    <form onSubmit={save} aria-busy={busy} className="onboarding-menu">
      <div className="onboarding-step-head">
        <h2 id="onboarding-step-menu">{ar ? 'المنيو بتاعك' : 'Your menu'}</h2>
        <p className="muted">
          {ar
            ? 'اختار شكل المنيو وضيف أول أصنافك. الصور والأحجام والإضافات والعروض تقدر تضيفها بعدين من لوحة المحل.'
            : 'Choose how the menu looks and add your first items. Photos, sizes, extras and offers can be added later from the dashboard.'}
        </p>
      </div>
      <div className="onboarding-menu-grid">
        <fieldset disabled={busy} className="onboarding-templates">
          {templates}
        </fieldset>
        <fieldset disabled={busy}>
          <legend className="onboarding-menu-items-title">
            {ar ? `أول أصنافك (لحد ${MAX_ITEMS})` : `Your first items (up to ${MAX_ITEMS})`}
          </legend>
          <ol className="onboarding-menu-items">
            {rows.map((row, at) => (
              <li key={at}>
                <input
                  aria-label={ar ? `اسم الصنف ${at + 1}` : `Item ${at + 1} name`}
                  placeholder={ar ? 'اسم الصنف' : 'Item name'}
                  maxLength={100}
                  value={row.name}
                  onChange={(e) =>
                    setRows(rows.map((r, i) => (i === at ? { ...r, name: e.target.value } : r)))
                  }
                />
                <input
                  aria-label={ar ? `سعر الصنف ${at + 1} بالجنيه` : `Item ${at + 1} price in EGP`}
                  placeholder={ar ? 'السعر' : 'Price'}
                  inputMode="decimal"
                  value={row.price}
                  aria-invalid={!!row.name.trim() && !Number.isFinite(toMinor(row.price))}
                  onChange={(e) =>
                    setRows(rows.map((r, i) => (i === at ? { ...r, price: e.target.value } : r)))
                  }
                />
                <span className="muted">{ar ? 'ج' : 'EGP'}</span>
                {rows.length > 1 && (
                  <button
                    type="button"
                    className="text-button"
                    aria-label={ar ? 'شيل الصنف' : 'Remove item'}
                    onClick={(event) => {
                      // Rows move up into each other's boxes: take the marks off first.
                      for (const box of event.currentTarget
                        .closest('ol')!
                        .querySelectorAll('input'))
                        clearInvalid(box);
                      setRows(rows.filter((_, i) => i !== at));
                    }}
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </ol>
          <div className="form-actions">
            {rows.length < MAX_ITEMS && (
              <button
                type="button"
                className="secondary small"
                onClick={() => setRows([...rows, { name: '', price: '' }])}
              >
                {ar ? '+ صنف كمان' : '+ Another item'}
              </button>
            )}
            {suggestion.samples.length > 0 && !filled.length && (
              <button type="button" className="text-button" onClick={useSamples}>
                {ar ? 'ابدأ بأصناف مقترحة وعدّلها' : 'Start from suggested items'}
              </button>
            )}
          </div>
        </fieldset>
        <div className="onboarding-menu-preview" aria-label={ar ? 'معاينة المنيو' : 'Menu preview'}>
          <p className="muted onboarding-menu-label">
            {filled.length
              ? ar
                ? 'زي ما زبونك هيشوفه'
                : 'As customers will see it'
              : ar
                ? 'أصناف للتجربة بس، مش هتتنشر. اكتب أول صنف وهتشوف منيو محلك هنا.'
                : 'Sample items, never published. Type your first item to see your own menu here.'}
          </p>
          <div className="onboarding-menu-phone">
            <MenuView
              key={layout}
              menu={filled.length ? menu : withSampleItems(menu)}
              lang={lang}
              brand={brand}
              imageUrl={(id) => sampleImages[id] ?? ''}
              logoUrl={logoUrl}
              ordering={ordering}
            />
          </div>
        </div>
      </div>
      {error != null && (
        <p role="alert" className="notice error">
          {errorText(error, lang)}
        </p>
      )}
      <div className="form-actions">
        <button className="primary" disabled={busy}>
          {busy
            ? ar
              ? 'بنحفظ…'
              : 'Saving…'
            : filled.length || badPrice || noName
              ? ar
                ? 'احفظ وكمّل'
                : 'Save and continue'
              : ar
                ? 'كمّل وضيف الأصناف بعدين'
                : 'Continue and add items later'}
        </button>
      </div>
    </form>
  );
}
