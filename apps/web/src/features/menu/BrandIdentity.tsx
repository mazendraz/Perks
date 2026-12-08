import type { BrandFont } from '../../../../../packages/contracts/src/branding.js';
import { FontPicker } from './FontPicker.js';
import { menuThemeStyle } from './menu-theme.js';
import './menu-view.css';

type Colors = [string, string, string];

/** Three colors read from the logo just uploaded; the owner takes them or keeps their own. */
export function SuggestedColors({
  colors,
  ar,
  onUse,
  onDismiss,
}: {
  colors: Colors;
  ar: boolean;
  onUse: (colors: Colors) => void;
  onDismiss: () => void;
}) {
  return (
    <div className="brand-suggestion" role="status">
      <p>{ar ? 'ألوان من اللوجو بتاعك:' : 'Colors from your logo:'}</p>
      <div className="brand-suggestion-swatches">
        {colors.map((color, index) => (
          <span key={index} className="brand-swatch" style={{ background: color }}>
            <bdi dir="ltr">{color}</bdi>
          </span>
        ))}
      </div>
      <div className="brand-suggestion-actions">
        <button type="button" className="secondary small" onClick={() => onUse(colors)}>
          {ar ? 'استخدم الألوان دي' : 'Use these colors'}
        </button>
        <button type="button" className="text-button" onClick={onDismiss}>
          {ar ? 'لأ، سيب ألواني' : 'No, keep mine'}
        </button>
      </div>
    </div>
  );
}

/**
 * How the shop's menu will look with these colors and font, before they are saved.
 * Saving the identity changes the menu and the loyalty card together.
 */
export function BrandMenuSample({
  name,
  logoUrl,
  primary,
  accent,
  surface,
  font,
  ar,
}: {
  name: string;
  logoUrl?: string;
  primary: string;
  accent: string;
  surface: string;
  font: BrandFont;
  ar: boolean;
}) {
  return (
    <figure className="brand-menu-sample">
      <div
        className="menu-view hero-compact"
        dir={ar ? 'rtl' : 'ltr'}
        style={menuThemeStyle({ primary, accent, surface, font })}
      >
        <div className="mv-head">
          {logoUrl ? (
            <img className="mv-logo" src={logoUrl} alt="" />
          ) : (
            <span className="mv-logo mv-logo-letter" aria-hidden="true">
              {Array.from(name.trim())[0] ?? '•'}
            </span>
          )}
          <div className="mv-head-copy">
            <strong className="brand-sample-title">
              {name || (ar ? 'اسم المحل' : 'Shop name')}
            </strong>
          </div>
        </div>
        <div className="mv-categories brand-sample-nav">
          <a aria-current="true">{ar ? 'مشروبات' : 'Drinks'}</a>
          <a>{ar ? 'حلويات' : 'Desserts'}</a>
        </div>
        <div className="mv-sections">
          <ul className="mv-list">
            <li className="mv-item mv-row">
              <span className="brand-sample-row">
                <span className="mv-item-copy">
                  <strong>{ar ? 'لاتيه' : 'Latte'}</strong>
                  <span className="mv-item-description">
                    {ar ? 'إسبريسو ولبن' : 'Espresso and milk'}
                  </span>
                </span>
                <span className="mv-price">{ar ? '45 ج.م.' : 'EGP 45'}</span>
              </span>
            </li>
          </ul>
        </div>
      </div>
      <figcaption className="muted">
        {ar
          ? 'كده المنيو هتبان. لما تحفظ، المنيو وكارت الولاء بيتغيروا مع بعض.'
          : 'This is how the menu will look. Saving changes the menu and the loyalty card together.'}
      </figcaption>
    </figure>
  );
}

export { FontPicker };
