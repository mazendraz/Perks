import type { ReactNode } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import {
  menuCharacters,
  menuSections,
  type MenuBrand,
  type MenuCharacter,
  type MenuLook,
  type MenuSection,
  type MerchantMenu,
} from '../../../../../packages/contracts/src/merchant-menu.js';
import { homeSections, menuText } from '../merchant-menu-format.js';
import { homeDesigns, menuPresets, menuStyle } from './menu-theme.js';
import { TemplateChoice } from './TemplateChoice.js';
import { PhotoPick, type PickedPhoto } from './PhotoPick.js';

/*
 * The owner's choices for how the menu looks: a ready-made preset, the template (seen as the real
 * menu, small), the first page and its sections, and the layout details. Every choice shows at
 * once in the preview beside it, which is the same menu customers get.
 */

type Props = {
  menu: MerchantMenu;
  setMenu: (menu: MerchantMenu) => void;
  lang: Language;
  brand: MenuBrand;
  /** Whether this shop's menu takes orders, so each template shows what customers get. */
  ordering: boolean;
  imageUrl: (id: string) => string;
  logoUrl: string | null;
  /** The picture behind the shop name on the first page, while it uploads. */
  heroUpload?: { preview: string; status: string };
  pickHero: (photo: PickedPhoto) => void;
};

function Choice<T extends string>({
  legend,
  name,
  value,
  options,
  change,
}: {
  legend: string;
  name: string;
  value: T;
  options: readonly (readonly [T, string])[];
  change: (value: T) => void;
}) {
  return (
    <fieldset className="me-choices me-segment">
      <legend>{legend}</legend>
      {options.map(([option, label]) => (
        <label key={option} className="me-choice">
          <input
            type="radio"
            name={name}
            checked={value === option}
            onChange={() => change(option)}
          />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );
}

const sectionNames: Record<MenuSection, { ar: string; en: string }> = {
  offers: { ar: 'العروض', en: 'Offers' },
  best: { ar: 'الأكتر طلبًا', en: 'Best sellers' },
  categories: { ar: 'أقسام المنيو', en: 'Menu sections' },
  loyalty: { ar: 'كارت الولاء', en: 'Loyalty card' },
};

const characterNames: Record<MenuCharacter, { ar: string; en: string }> = {
  clean: { ar: 'هادي', en: 'Clean' },
  warm: { ar: 'دافي', en: 'Warm' },
  classic: { ar: 'كلاسيك', en: 'Classic' },
  bold: { ar: 'جريء', en: 'Bold' },
  playful: { ar: 'مرح', en: 'Playful' },
};

export function LookSettings({
  menu,
  setMenu,
  lang,
  brand,
  ordering,
  imageUrl,
  logoUrl,
  heroUpload,
  pickHero,
}: Props) {
  const ar = lang === 'ar';
  const look = menu.look ?? {};
  const setLook = (patch: Partial<MenuLook>) => setMenu({ ...menu, look: { ...look, ...patch } });
  const items = menu.categories.flatMap((category) => category.items);
  const hasItems = items.length > 0;
  const sections = homeSections(menu);
  const moveSection = (from: number, to: number) => {
    const next = [...sections];
    const [entry] = next.splice(from, 1);
    next.splice(to, 0, entry!);
    setLook({ sections: next });
  };
  const box = (title: string, children: ReactNode, hint?: string) => (
    <section className="me-look-box">
      <h3>{title}</h3>
      {hint && <p className="muted">{hint}</p>}
      {children}
    </section>
  );
  return (
    <>
      {box(
        ar ? 'ابدأ من شكل جاهز' : 'Start from a preset',
        <div className="me-presets">
          {menuPresets.map((preset) => {
            const colors = preset.theme ?? {
              primary: brand.primary,
              accent: brand.accent,
              surface: brand.surface,
            };
            return (
              <button
                key={preset.id}
                type="button"
                className="me-preset"
                aria-pressed={look.preset === preset.id}
                onClick={() =>
                  setMenu({
                    ...menu,
                    theme: preset.theme,
                    lettering: 'style',
                    look: { ...look, ...preset.look, preset: preset.id },
                  })
                }
              >
                <span className="me-preset-colors" aria-hidden="true">
                  {[colors.surface, colors.primary, colors.accent].map((color, at) => (
                    <i key={at} style={{ background: color }} />
                  ))}
                </span>
                <span>{preset.name[lang]}</span>
              </button>
            );
          })}
        </div>,
        ar
          ? 'كل شكل بيغيّر الألوان والتفاصيل مع بعض، وبعدها تقدر تعدّل أي حاجة.'
          : 'Each preset sets colors and details together; change anything after.',
      )}
      <TemplateChoice
        menu={menu}
        onChange={(layout) => setMenu({ ...menu, layout })}
        lang={lang}
        brand={brand}
        imageUrl={imageUrl}
        logoUrl={logoUrl}
        hasItems={hasItems}
        ordering={ordering}
      />
      {box(
        ar ? 'شخصية المنيو' : 'The menu’s personality',
        <Choice
          legend={ar ? 'الشخصية' : 'Personality'}
          name="menu-character"
          value={look.character ?? 'none'}
          options={[
            ['none', ar ? 'زي القالب' : 'As the template'],
            ...menuCharacters.map((key) => [key, characterNames[key][lang]] as const),
          ]}
          change={(character) =>
            setMenu({
              ...menu,
              // Its lettering is half of it: seen at once, over the shop font.
              ...(character !== 'none' && { lettering: 'style' }),
              look: { ...look, character: character === 'none' ? undefined : character },
            })
          }
        />,
        ar
          ? 'بتغيّر الخط وشكل إطار الصور وأعلى الصفحة، من غير ما تغيّر ألوانك، عشان منيو محلك مايشبهش غيره.'
          : 'Changes the lettering, photo frames and top of the page, never your colors, so your menu looks like no one else’s.',
      )}
      {box(
        ar ? 'أول ما الزبون يفتح' : 'When customers open the menu',
        <>
          <Choice
            legend={ar ? 'يفتح على' : 'Opens on'}
            name="menu-start"
            value={look.start ?? 'browse'}
            options={[
              ['home', ar ? 'صفحة أولى' : 'A first page'],
              ['browse', ar ? 'القالب على طول' : 'The template'],
            ]}
            change={(start) => setLook({ start })}
          />
          <ol className="me-sections" aria-label={ar ? 'أجزاء الصفحة' : 'Page sections'}>
            {sections.map((entry, at) => (
              <li key={entry.kind}>
                <label className="me-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={entry.on}
                    onChange={(event) =>
                      setLook({
                        sections: sections.map((section) =>
                          section.kind === entry.kind
                            ? { ...section, on: event.target.checked }
                            : section,
                        ),
                      })
                    }
                  />
                  <span>{sectionNames[entry.kind][lang]}</span>
                </label>
                <button
                  type="button"
                  className="me-icon-button"
                  aria-label={(ar ? 'لفوق: ' : 'Move up: ') + sectionNames[entry.kind][lang]}
                  disabled={at === 0}
                  onClick={() => moveSection(at, at - 1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="me-icon-button"
                  aria-label={(ar ? 'لتحت: ' : 'Move down: ') + sectionNames[entry.kind][lang]}
                  disabled={at === menuSections.length - 1}
                  onClick={() => moveSection(at, at + 1)}
                >
                  ↓
                </button>
              </li>
            ))}
          </ol>
          <p className="muted">
            {look.start === 'home'
              ? ar
                ? 'الصفحة الأولى بتاخد شكل القالب اللي اخترته، والأجزاء دي بتظهر فيها بالترتيب ده. أي جزء فاضي مش بيظهر.'
                : 'The first page follows the template you picked, with these in this order. Empty ones never show.'
              : ar
                ? 'من غير صفحة أولى، العروض والأكتر طلبًا وكارت الولاء بيظهروا جوه القالب لو شغالين.'
                : 'Without a first page, offers, best sellers and the loyalty card show inside the template when on.'}
          </p>
          <Choice
            legend={ar ? 'الأكتر طلبًا' : 'Best sellers'}
            name="menu-best"
            value={look.best?.length ? 'pick' : 'auto'}
            options={[
              ['auto', ar ? 'الأصناف المعلّمة «الأكتر طلبًا»' : 'Items marked “Best seller”'],
              ['pick', ar ? 'أختارهم بنفسي' : 'I’ll choose them'],
            ]}
            change={(mode) => {
              const marked = items.filter((item) => item.tags?.includes('best')).slice(0, 12);
              setLook({
                best:
                  mode === 'auto'
                    ? undefined
                    : (marked.length ? marked : items.slice(0, 1)).map((item) => item.id),
              });
            }}
          />
          {!!look.best?.length && (
            <div className="me-best-pick">
              {items.map((item) => {
                const on = look.best!.includes(item.id);
                return (
                  <label key={item.id} className="me-chip-check">
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={!on && look.best!.length >= 12}
                      onChange={() => {
                        const next = on
                          ? look.best!.filter((id) => id !== item.id)
                          : [...look.best!, item.id];
                        setLook({ best: next.length ? next : undefined });
                      }}
                    />
                    <span>{menuText(item.name, lang)}</span>
                  </label>
                );
              })}
            </div>
          )}
          <Choice
            legend={ar ? 'أعلى الصفحة الأولى' : 'Top of the first page'}
            name="menu-hero"
            value={look.hero ?? 'tall'}
            options={[
              ['compact', ar ? 'بسيط' : 'Simple'],
              ['tall', ar ? 'بلون المحل' : 'Brand color'],
              ['image', ar ? 'بصورة' : 'With a picture'],
            ]}
            change={(hero) => setLook({ hero })}
          />
          {look.hero === 'image' && (
            <div className="me-hero-picture">
              {heroUpload && heroUpload.status !== 'done' ? (
                <>
                  <img src={heroUpload.preview} alt="" />
                  <p role="status">
                    {heroUpload.status === 'failed'
                      ? ar
                        ? 'الصورة ماترفعتش. اختارها تاني.'
                        : 'The picture didn’t upload. Choose it again.'
                      : ar
                        ? 'الصورة بتترفع…'
                        : 'Uploading picture…'}
                  </p>
                </>
              ) : (
                look.heroImage && <img src={imageUrl(look.heroImage)} alt="" />
              )}
              <PhotoPick
                ar={ar}
                aspect={4 / 3}
                label={
                  look.heroImage
                    ? ar
                      ? 'غيّر الصورة'
                      : 'Change the picture'
                    : ar
                      ? '+ صورة للصفحة الأولى'
                      : '+ A picture for the first page'
                }
                onPicked={pickHero}
              />
              {look.heroImage && (
                <button
                  type="button"
                  className="text-button me-danger-text"
                  onClick={() => setLook({ heroImage: null })}
                >
                  {ar ? 'شيل الصورة' : 'Remove the picture'}
                </button>
              )}
            </div>
          )}
        </>,
      )}
      <details className="me-look-box me-look-details">
        <summary>{ar ? 'تفاصيل أكتر' : 'More details'}</summary>
        <>
          <Choice
            legend={ar ? 'حجم اللوجو' : 'Logo size'}
            name="menu-logo"
            value={look.logo ?? 'medium'}
            options={[
              ['small', ar ? 'صغير' : 'Small'],
              ['medium', ar ? 'وسط' : 'Medium'],
              ['large', ar ? 'كبير' : 'Large'],
            ]}
            change={(logo) => setLook({ logo })}
          />
          <Choice
            legend={ar ? 'الأقسام بتظهر بـ' : 'Sections show'}
            name="menu-categories"
            value={look.categories ?? homeDesigns[menuStyle(menu.layout)].pictures}
            options={[
              ['icons', ar ? 'أيقونة' : 'An icon'],
              ['photos', ar ? 'صورة' : 'A photo'],
              ['text', ar ? 'الاسم بس' : 'The name only'],
            ]}
            change={(categories) => setLook({ categories })}
          />
          <Choice
            legend={ar ? 'صور المنتجات' : 'Product photos'}
            name="menu-fit"
            value={look.fit ?? 'auto'}
            options={[
              ['auto', ar ? 'تلقائي' : 'Automatic'],
              ['fit', ar ? 'الصورة كلها' : 'Whole photo'],
              ['fill', ar ? 'تملا الإطار' : 'Fill the frame'],
            ]}
            change={(fit) => setLook({ fit })}
          />
          <p className="muted">
            {ar
              ? 'التلقائي: صورة الاستوديو بتظهر كلها على لون خلفيتها، والصورة اللي ليها خلفية حقيقية بتملا إطارها. تقدر تغيّر كل صورة لوحدها من الصنف.'
              : 'Automatic: studio shots show whole on their own background color, photographs fill their frame. Each photo can be changed from its item.'}
          </p>
          <Choice
            legend={ar ? 'شكل إطار الصورة' : 'Photo frame'}
            name="menu-ratio"
            value={look.ratio ?? 'square'}
            options={[
              ['square', ar ? 'مربع' : 'Square'],
              ['portrait', ar ? 'طولي' : 'Portrait'],
              ['landscape', ar ? 'عرضي' : 'Landscape'],
            ]}
            change={(ratio) => setLook({ ratio })}
          />
          <Choice
            legend={ar ? 'الحواف' : 'Corners'}
            name="menu-radius"
            value={look.radius ?? 'soft'}
            options={[
              ['sharp', ar ? 'حادة' : 'Sharp'],
              ['soft', ar ? 'ناعمة' : 'Soft'],
              ['round', ar ? 'مدورة' : 'Round'],
            ]}
            change={(radius) => setLook({ radius })}
          />
          <Choice
            legend={ar ? 'المسافات' : 'Spacing'}
            name="menu-density"
            value={look.density ?? 'comfortable'}
            options={[
              ['comfortable', ar ? 'مريحة' : 'Comfortable'],
              ['compact', ar ? 'متقاربة' : 'Compact'],
            ]}
            change={(density) => setLook({ density })}
          />
          <Choice
            legend={ar ? 'لما الزبون يفتح صنف' : 'When an item opens'}
            name="menu-customize"
            value={look.customize ?? 'sheet'}
            options={[
              ['sheet', ar ? 'من تحت' : 'A sheet'],
              ['page', ar ? 'صفحة كاملة' : 'A full page'],
              ['steps', ar ? 'خطوة بخطوة' : 'Step by step'],
            ]}
            change={(customize) => setLook({ customize })}
          />
          <Choice
            legend={ar ? 'شكل العروض' : 'Offers'}
            name="menu-offers"
            value={look.offers ?? 'auto'}
            options={[
              ['auto', ar ? 'حسب القالب' : 'As the template'],
              ['slides', ar ? 'صورة عريضة' : 'Wide slides'],
              ['cards', ar ? 'كروت' : 'Cards'],
              ['stories', ar ? 'ستوريز، ومعاها الجديد' : 'Stories, with what is new'],
            ]}
            change={(offers) => setLook({ offers: offers === 'auto' ? undefined : offers })}
          />
          <label className="me-switch">
            <input
              type="checkbox"
              role="switch"
              checked={!!look.suggest}
              onChange={(event) => setLook({ suggest: event.target.checked || undefined })}
            />
            <span>{ar ? 'زرار «محتار؟ اختارلي»' : '“Can’t decide? Pick for me” button'}</span>
          </label>
          {['photo', 'price', 'picks'].includes(menuStyle(menu.layout)) && (
            <label className="me-switch">
              <input
                type="checkbox"
                role="switch"
                checked={!!look.folded}
                onChange={(event) => setLook({ folded: event.target.checked || undefined })}
              />
              <span>
                {ar
                  ? 'الأقسام مقفولة وبتتفتح بالضغط (للمنيو الطويل)'
                  : 'Sections folded until tapped (for long menus)'}
              </span>
            </label>
          )}
          <label className="me-switch">
            <input
              type="checkbox"
              role="switch"
              checked={!!look.notes}
              onChange={(event) => setLook({ notes: event.target.checked || undefined })}
            />
            <span>
              {ar ? 'الزبون يقدر يكتب ملاحظة على الصنف' : 'Customers can add a note to an item'}
            </span>
          </label>
        </>
      </details>
    </>
  );
}
