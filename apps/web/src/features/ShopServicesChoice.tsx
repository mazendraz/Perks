import type { Language } from '../../../../packages/contracts/src/index.js';
import {
  shopServices,
  type ShopServices,
} from '../../../../packages/contracts/src/provisioning.js';

const names: Record<ShopServices, { ar: string; en: string }> = {
  both: { ar: 'كارت الولاء والمنيو', en: 'Loyalty card and menu' },
  loyalty: { ar: 'كارت الولاء بس', en: 'Loyalty card only' },
  menu: { ar: 'المنيو بس', en: 'Menu only' },
};

/** What the shop bought. Its dashboard shows only that. */
export function ShopServicesChoice({
  lang,
  value,
  disabled,
  onChange,
}: {
  lang: Language;
  value: ShopServices;
  disabled?: boolean;
  onChange: (services: ShopServices) => void;
}) {
  return (
    <fieldset className="shop-services" disabled={disabled}>
      <legend>{lang === 'ar' ? 'المحل هياخد إيه؟' : 'What does this shop get?'}</legend>
      {shopServices.map((services) => (
        <label key={services}>
          <input
            type="radio"
            name="shop-services"
            checked={value === services}
            onChange={() => onChange(services)}
          />
          <span>{names[services][lang]}</span>
        </label>
      ))}
    </fieldset>
  );
}
