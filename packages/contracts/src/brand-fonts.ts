/* The shop fonts, apart from the schemas so the customers' menu can load them without Zod. */

/**
 * The shop's typeface, chosen once in its identity and used by the menu (and anything new).
 * Each Arabic face has Latin letters drawn to match, so English text pairs with it.
 */
export const brandFonts = [
  'cairo',
  'tajawal',
  'plex',
  'baloo',
  'almarai',
  'amiri',
  'elmessiri',
  'lalezar',
] as const;
export type BrandFont = (typeof brandFonts)[number];
export const brandFontInfo: Record<
  BrandFont,
  { name: string; mood: 'modern' | 'friendly' | 'classic' | 'bold'; heading: string; body: string }
> = {
  cairo: { name: 'Cairo', mood: 'modern', heading: 'Menu Cairo', body: 'Menu Cairo' },
  tajawal: { name: 'Tajawal', mood: 'modern', heading: 'Menu Tajawal', body: 'Menu Tajawal' },
  plex: {
    name: 'IBM Plex Sans Arabic',
    mood: 'modern',
    heading: 'Menu Plex',
    body: 'Menu Plex',
  },
  baloo: { name: 'Baloo Bhaijaan 2', mood: 'friendly', heading: 'Menu Baloo', body: 'Menu Baloo' },
  almarai: { name: 'Almarai', mood: 'friendly', heading: 'Menu Almarai', body: 'Menu Almarai' },
  amiri: { name: 'Amiri', mood: 'classic', heading: 'Menu Amiri', body: 'Menu Amiri' },
  elmessiri: {
    name: 'El Messiri',
    mood: 'classic',
    heading: 'Menu El Messiri',
    body: 'Menu El Messiri',
  },
  // Lalezar is a display face: headings only, with Cairo for everything else.
  lalezar: { name: 'Lalezar', mood: 'bold', heading: 'Menu Lalezar', body: 'Menu Cairo' },
};
export const brandFontMoods: Record<
  (typeof brandFontInfo)[BrandFont]['mood'],
  { ar: string; en: string }
> = {
  modern: { ar: 'مودرن ونضيف', en: 'Modern and clean' },
  friendly: { ar: 'ودود', en: 'Friendly' },
  classic: { ar: 'كلاسيك وفخم', en: 'Classic and elegant' },
  bold: { ar: 'جريء', en: 'Bold' },
};
