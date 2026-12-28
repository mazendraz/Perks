import type { Language } from '../../../../packages/contracts/src/index.js';
import { MenuEditor } from './menu/MenuEditor.js';

/* Apart from the customers' page, which never downloads the editor. */
export function MerchantMenuEditor({
  merchantId,
  lang,
  onOpenBrand,
  onOpenPlan,
}: {
  merchantId: string;
  lang: Language;
  onOpenBrand?: () => void;
  onOpenPlan?: () => void;
}) {
  return (
    <MenuEditor
      merchantId={merchantId}
      lang={lang}
      onOpenBrand={onOpenBrand}
      onOpenPlan={onOpenPlan}
    />
  );
}
