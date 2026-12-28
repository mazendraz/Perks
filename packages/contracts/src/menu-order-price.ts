import type { MenuOrderLine, MenuOrderLineInput } from './menu-order.js';
import type { MenuItem, MerchantMenu } from './merchant-menu.js';

/* Apart from the schemas, so the customers' menu can price an order without loading Zod. */

/**
 * The order priced from the live menu, or null when any line no longer fits it (an item taken
 * off, sold out, or a choice that does not exist). The customer is then asked to check the order
 * rather than having part of it dropped silently.
 */
export function priceMenuOrder(
  menu: MerchantMenu,
  lines: MenuOrderLineInput[],
): { lines: MenuOrderLine[]; total: number; count: number } | null {
  const items = new Map<string, MenuItem>(
    menu.categories.flatMap((category) => category.items.map((item) => [item.id, item] as const)),
  );
  const priced: MenuOrderLine[] = [];
  for (const line of lines) {
    const item = items.get(line.item);
    if (!item?.available) return null;
    const size = item.sizes ? item.sizes[line.size] : undefined;
    if (item.sizes ? !size : line.size !== 0) return null;
    if (new Set(line.extras).size !== line.extras.length) return null;
    const extras = line.extras.map((index) => item.extras?.[index]);
    if (extras.some((extra) => !extra)) return null;
    const groups = item.groups ?? [];
    if ((line.choices?.length ?? 0) > groups.length) return null;
    const picked = groups.map((group, at) => {
      const chosen = line.choices?.[at] ?? [];
      const options = chosen.map((index) => group.options[index]);
      const fits =
        options.every(Boolean) &&
        new Set(chosen).size === chosen.length &&
        (!group.required || chosen.length > 0) &&
        (group.multiple
          ? chosen.length <= (group.max ?? group.options.length)
          : chosen.length <= 1);
      return fits ? options : null;
    });
    if (picked.some((options) => !options)) return null;
    const options = picked.flatMap((entry) => entry!);
    const unit =
      (size?.price ?? item.price) +
      options.reduce((sum, option) => sum + option!.price, 0) +
      extras.reduce((sum, extra) => sum + extra!.price, 0);
    priced.push({
      item: item.id,
      name: { ar: item.name.ar, en: item.name.en },
      choices: [size, ...options, ...extras].flatMap((entry) =>
        entry ? [{ ar: entry.name.ar, en: entry.name.en }] : [],
      ),
      ...(line.note ? { note: line.note } : {}),
      count: line.count,
      unit,
    });
  }
  const count = priced.reduce((sum, line) => sum + line.count, 0);
  if (count > 200) return null;
  return { lines: priced, total: priced.reduce((sum, l) => sum + l.unit * l.count, 0), count };
}
