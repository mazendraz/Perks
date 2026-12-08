import {
  brandFontInfo,
  brandFontMoods,
  brandFonts,
  type BrandFont,
} from '../../../../../packages/contracts/src/branding.js';
import { menuThemeStyle } from './menu-theme.js';
import './menu-fonts.css';

/** The eight shop fonts, each showing the shop's own name written in it. */
export function FontPicker({
  value,
  onChange,
  sample,
  ar,
  name = 'brand-font',
}: {
  value: BrandFont;
  onChange: (font: BrandFont) => void;
  sample: string;
  ar: boolean;
  name?: string;
}) {
  const moods = [...new Set(brandFonts.map((font) => brandFontInfo[font].mood))];
  return (
    <fieldset className="font-picker">
      <legend>{ar ? 'الخط' : 'Font'}</legend>
      {moods.map((mood) => (
        <div key={mood} className="font-picker-group">
          <p className="font-picker-mood">{brandFontMoods[mood][ar ? 'ar' : 'en']}</p>
          <div className="font-picker-options">
            {brandFonts
              .filter((font) => brandFontInfo[font].mood === mood)
              .map((font) => {
                const style = menuThemeStyle({
                  primary: '#181b38',
                  accent: '#181b38',
                  surface: '#ffffff',
                  font,
                }) as Record<string, string>;
                return (
                  <label key={font} className="font-picker-option">
                    <input
                      type="radio"
                      name={name}
                      value={font}
                      checked={value === font}
                      onChange={() => onChange(font)}
                    />
                    <span
                      className="font-picker-sample"
                      dir="auto"
                      style={{ fontFamily: style['--m-font-heading'] }}
                    >
                      {sample || (ar ? 'اسم المحل' : 'Shop name')}
                    </span>
                    <span className="font-picker-name">
                      {brandFontInfo[font].name}
                      {font === 'lalezar' && (ar ? ' · للعناوين بس' : ' · headings only')}
                    </span>
                  </label>
                );
              })}
          </div>
        </div>
      ))}
    </fieldset>
  );
}
