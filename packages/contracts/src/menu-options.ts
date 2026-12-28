/* The choices a menu is built from, apart from the schemas so the customers' menu can use them
 * without loading Zod. */

/** Small marks on an item: best seller, new, spicy, and Lent-friendly (no animal products). */
export const menuTags = ['best', 'new', 'spicy', 'vegan'] as const;
export type MenuTag = (typeof menuTags)[number];

/** What an item contains that some people cannot eat. The shop says it; nothing is guessed. */
export const menuAllergens = [
  'gluten',
  'milk',
  'egg',
  'nuts',
  'peanut',
  'sesame',
  'soy',
  'fish',
  'shellfish',
] as const;
export type MenuAllergen = (typeof menuAllergens)[number];

/**
 * How a photo sits in its frame. `fit` shows all of it on its own background color, `fill` covers
 * the frame (cropping around `focus`), `auto` decides from the photo: plain studio backgrounds
 * fit, photographs with a scene fill.
 */
export const imageFits = ['auto', 'fit', 'fill'] as const;
export type ImageFit = (typeof imageFits)[number];

/** The parts of the menu's first page, in the owner's order. */
export const menuSections = ['offers', 'best', 'categories', 'loyalty'] as const;
export type MenuSection = (typeof menuSections)[number];

/**
 * The menu's personality: lettering, the top of the page, the picture frames and a light pattern,
 * over any template. Without one, the template keeps its own.
 */
export const menuCharacters = ['clean', 'warm', 'classic', 'bold', 'playful'] as const;
export type MenuCharacter = (typeof menuCharacters)[number];
