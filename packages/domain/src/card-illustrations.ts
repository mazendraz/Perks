import type { CardTemplate } from '../../contracts/src/branding.js';
/**
 * Colourful sticker artwork for the illustrated editions (burger, pizza, nails, coffee pop,
 * carnival). Unlike the line art in card-art.ts these are drawn in their own fixed colours on a
 * fixed light paper, so the card is colourful whatever the shop's brand colours are. Drawn in the
 * same 600×420 box and shared by the web card and the Wallet artwork.
 */
const OUT = '#3b2a20';
const s = `stroke="${OUT}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"`;
/** A sticker drawn in a 100×100 box, placed with its centre at (x, y), turned and sized. */
const at = (x: number, y: number, size: number, turn: number, inner: string) =>
  `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${size / 100}) translate(-50 -50)">${inner}</g>`;

const burger =
  `<path d="M14 46Q14 14 50 14Q86 14 86 46Z" fill="#f5a142" ${s}/>` +
  `<path d="M34 26h.1M48 22h.1M62 27h.1M42 35h.1M58 36h.1" stroke="#fff4d8" stroke-width="5" stroke-linecap="round"/>` +
  `<path d="M10 50l8-5 8 5 8-5 8 5 8-5 8 5 8-5 8 5 8-5 8 5v6H10Z" fill="#6cc04a" ${s}/>` +
  `<path d="M14 56h72l-10 9-10-6-12 9-12-9-12 9-10-6Z" fill="#ffd23f" ${s}/>` +
  `<rect x="11" y="60" width="78" height="15" rx="7.5" fill="#7a3e1d" ${s}/>` +
  `<path d="M14 78H86Q86 90 72 90H28Q14 90 14 78Z" fill="#f5a142" ${s}/>`;
const fries =
  `<path d="M33 30v32M42 24v38M51 20v42M60 25v37M68 31v31" stroke="${OUT}" stroke-width="10" stroke-linecap="round"/>` +
  `<path d="M33 30v32M42 24v38M51 20v42M60 25v37M68 31v31" stroke="#ffd23f" stroke-width="5" stroke-linecap="round"/>` +
  `<path d="M24 46h52l-8 46H32Z" fill="#e63946" ${s}/><path d="M38 64q12 8 24 0" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`;
const drop = (fill: string) =>
  `<path d="M50 10C50 10 78 44 78 62A28 28 0 0 1 22 62C22 44 50 10 50 10Z" fill="${fill}" ${s}/><path d="M36 62a14 14 0 0 0 8 13" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".8"/>`;
const soda =
  `<path d="M56 6l-6 22" fill="none" stroke="${OUT}" stroke-width="9" stroke-linecap="round"/><path d="M56 6l-6 22" fill="none" stroke="#4cc9f0" stroke-width="4" stroke-linecap="round"/>` +
  `<path d="M24 28h52l-6 64H30Z" fill="#e63946" ${s}/><rect x="20" y="22" width="60" height="10" rx="5" fill="#fff" ${s}/><path d="M30 54h40" stroke="#fff" stroke-width="7"/>`;
const squiggle = (color: string) =>
  `<path d="M8 50q10-22 21 0t21 0 21 0 21 0" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round"/>`;

const slice =
  `<path d="M50 94L10 22Q50 2 90 22Z" fill="#ffcf48" ${s}/>` +
  `<path d="M10 22Q50 2 90 22L84 32Q50 14 16 32Z" fill="#e39a4f" ${s}/>` +
  `<circle cx="44" cy="44" r="8" fill="#d62828" ${s}/><circle cx="62" cy="54" r="7" fill="#d62828" ${s}/><circle cx="48" cy="70" r="6" fill="#d62828" ${s}/>` +
  `<path d="M30 52q6-8 12 0q-6 8-12 0Z" fill="#3a9d4a"/><path d="M64 36q6-8 12 0q-6 8-12 0Z" fill="#3a9d4a"/>`;
const pizza =
  `<circle cx="50" cy="50" r="42" fill="#e39a4f" ${s}/><circle cx="50" cy="50" r="33" fill="#ffcf48"/>` +
  `<path d="M50 17v66M17 50h66M27 27l46 46M73 27 27 73" stroke="#e39a4f" stroke-width="2"/>` +
  [
    [36, 34],
    [62, 32],
    [68, 58],
    [42, 64],
    [52, 48],
  ]
    .map(
      ([x, y]) =>
        `<circle cx="${x}" cy="${y}" r="6.5" fill="#d62828" stroke="${OUT}" stroke-width="2"/>`,
    )
    .join('');
const tomato = `<circle cx="50" cy="56" r="34" fill="#e63946" ${s}/><path d="M50 24l7-10 2 12 12-4-8 10 10 6H38l10-6-8-10 12 4Z" fill="#3a9d4a" ${s}/><path d="M32 52a18 18 0 0 1 10-14" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".7"/>`;
const leaf = `<path d="M14 80Q20 22 86 16Q82 76 14 80Z" fill="#3a9d4a" ${s}/><path d="M18 76Q46 50 80 22" fill="none" stroke="#bfe8a6" stroke-width="3" stroke-linecap="round"/>`;
const mushroom = `<path d="M14 50Q14 16 50 16Q86 16 86 50Z" fill="#f2e2d0" ${s}/><path d="M38 50h24l-3 34H41Z" fill="#fff4e4" ${s}/>`;

const polish = (body: string) =>
  `<rect x="38" y="6" width="24" height="34" rx="5" fill="${OUT}" ${s}/><rect x="42" y="10" width="5" height="26" rx="2.5" fill="#fff" opacity=".35"/>` +
  `<rect x="20" y="38" width="60" height="56" rx="14" fill="${body}" ${s}/><path d="M30 50v30" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".55"/>`;
const nail = (color: string) =>
  `<path d="M28 94V40Q28 8 50 8Q72 8 72 40V94Z" fill="#f6d2bd" ${s}/><path d="M33 64V40Q33 15 50 15Q67 15 67 40V64Q50 72 33 64Z" fill="${color}" ${s}/><path d="M42 26q4-6 10-7" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".7"/>`;
const sparkle = (color: string) =>
  `<path d="M50 6Q55 45 94 50Q55 55 50 94Q45 55 6 50Q45 45 50 6Z" fill="${color}" ${s}/>`;
const heart = (color: string) =>
  `<path d="M50 88L16 54A20 20 0 0 1 50 26A20 20 0 0 1 84 54Z" fill="${color}" ${s}/><path d="M28 46a10 10 0 0 1 8-8" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".7"/>`;
const dot = (color: string) => `<circle cx="50" cy="50" r="30" fill="${color}" ${s}/>`;

const takeaway =
  `<path d="M26 30h48l-7 64H33Z" fill="#fffaf2" ${s}/><path d="M29 52h42l-3 24H32Z" fill="#c97b4a" ${s}/>` +
  `<path d="M22 22h56l-2 10H24Z" fill="#6f4e37" ${s}/><path d="M32 22q2-12 18-12t18 12" fill="#6f4e37" ${s}/><path d="M43 64l7-6 7 6-7 6Z" fill="#fffaf2"/>`;
const mug =
  `<path d="M74 44h6a12 12 0 0 1 0 24h-6" fill="none" stroke="${OUT}" stroke-width="10"/><path d="M74 44h6a12 12 0 0 1 0 24h-6" fill="none" stroke="#ff7b54" stroke-width="4"/>` +
  `<path d="M18 36h58v34a18 18 0 0 1-18 18H36a18 18 0 0 1-18-18Z" fill="#ff7b54" ${s}/><ellipse cx="47" cy="38" rx="26" ry="6" fill="#8b5a3c" ${s}/>` +
  `<path d="M47 58l-8-8a5 5 0 0 1 8-6a5 5 0 0 1 8 6Z" fill="#fff"/>` +
  `<path d="M36 24q-6-8 0-16M50 24q-6-8 0-16M64 24q-6-8 0-16" fill="none" stroke="#b9a397" stroke-width="4" stroke-linecap="round"/>`;
const bean = `<ellipse cx="50" cy="50" rx="26" ry="36" fill="#6f4e37" ${s}/><path d="M50 16q-12 18 0 34t0 34" fill="none" stroke="#c9a27e" stroke-width="5" stroke-linecap="round"/>`;
const croissant =
  `<path d="M8 66Q14 26 50 24Q86 26 92 66Q76 54 66 60Q58 46 50 46Q42 46 34 60Q24 54 8 66Z" fill="#f5a142" ${s}/>` +
  `<path d="M34 38l6 18M50 30v16M66 38l-6 18" fill="none" stroke="#b5651d" stroke-width="4" stroke-linecap="round"/>`;
const donut =
  `<circle cx="50" cy="50" r="40" fill="#f5c27a" ${s}/><path d="M14 46Q18 14 50 12Q82 14 86 46Q80 58 70 52Q62 66 50 58Q38 66 30 52Q20 58 14 46Z" fill="#ff8fab" ${s}/><circle cx="50" cy="44" r="12" fill="#fffaf2" ${s}/>` +
  `<path d="M28 30l5 3M66 26l-3 5M74 40l5 2M36 50l-4 4M58 22l4 2" stroke="#4cc9f0" stroke-width="4" stroke-linecap="round"/>`;

const star = (color: string) =>
  `<path d="M50 6l12.4 25.2 27.8 4-20.1 19.6 4.7 27.7L50 69.4 25.2 82.5l4.7-27.7L9.8 35.2l27.8-4Z" fill="${color}" ${s}/>`;
const smiley = `<circle cx="50" cy="50" r="40" fill="#ffd23f" ${s}/><circle cx="37" cy="42" r="5" fill="${OUT}"/><circle cx="63" cy="42" r="5" fill="${OUT}"/><path d="M32 58q18 20 36 0" fill="none" ${s}/>`;
const zigzag = (color: string) =>
  `<path d="M6 62l15-24 15 24 14-24 15 24 14-24 15 24" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`;
const ring = (color: string) =>
  `<circle cx="50" cy="50" r="30" fill="none" stroke="${OUT}" stroke-width="16"/><circle cx="50" cy="50" r="30" fill="none" stroke="${color}" stroke-width="10"/>`;
const triangle = (color: string) => `<path d="M50 12L90 84H10Z" fill="${color}" ${s}/>`;

/** Stickers scattered round the edges, a little in the middle, so the stamps stay readable. */
type Place = [x: number, y: number, size: number, turn: number, sticker: string];
const layout = (places: Place[]) => places.map((p) => at(...p)).join('');

export interface CardIllustration {
  /** The card's paper. Text, stamps and the brand mark are chosen to read on it. */
  background: string;
  /** How strongly the stickers show behind the card's text and stamps. */
  opacity: number;
  /** The stickers in the web card's 600×420 box. */
  markup: string;
  places: Place[];
}
const illustration = (background: string, opacity: number, places: Place[]): CardIllustration => ({
  background,
  opacity,
  markup: layout(places),
  places,
});
/**
 * The same stickers for a card face of another shape (the tall iPhone poster, the thin older
 * iPhone strip): each sticker keeps its place relative to the card, so none is cut off at the
 * sides, and all are resized by the same amount, so none is stretched.
 */
export function illustrationMarkup(art: CardIllustration, W: number, H: number, size = 1) {
  const k = Math.sqrt((W * H) / (600 * 420)) * size;
  return art.places
    .map(([x, y, s, turn, sticker]) => at((x / 600) * W, (y / 420) * H, s * k, turn, sticker))
    .join('');
}
export const cardIllustrations: Partial<Record<CardTemplate, CardIllustration>> = {
  burger: illustration('#fff3d6', 0.5, [
    [520, 70, 120, 12, burger],
    [70, 350, 110, -10, fries],
    [300, 395, 60, 0, squiggle('#e63946')],
    [470, 330, 90, 8, soda],
    [180, 40, 48, -20, drop('#e63946')],
    [560, 220, 44, 18, drop('#ffd23f')],
    [40, 150, 42, 0, squiggle('#ffd23f')],
    [330, 30, 40, 0, squiggle('#6cc04a')],
    [220, 300, 70, -14, burger],
    [400, 175, 34, 30, drop('#ffd23f')],
    [150, 200, 34, -25, drop('#e63946')],
    [580, 395, 50, 0, squiggle('#ffd23f')],
  ]),
  pizza: illustration('#fff6e8', 0.5, [
    [520, 80, 140, 10, pizza],
    [70, 340, 110, -22, slice],
    [460, 340, 92, 160, slice],
    [200, 40, 60, -8, tomato],
    [40, 140, 52, 30, leaf],
    [300, 380, 54, -40, leaf],
    [580, 230, 50, 0, mushroom],
    [240, 250, 46, 12, tomato],
    [370, 200, 44, 60, leaf],
    [140, 210, 40, 0, mushroom],
    [360, 30, 36, 0, tomato],
  ]),
  nails: illustration('#ffe9ef', 0.5, [
    [530, 80, 120, 14, polish('#ff5d8f')],
    [70, 330, 104, -12, polish('#b892ff')],
    [460, 330, 84, 18, nail('#ff5d8f')],
    [230, 380, 70, -20, nail('#e63946')],
    [200, 40, 46, 0, sparkle('#f4c95d')],
    [580, 220, 40, 0, sparkle('#f4c95d')],
    [340, 40, 44, -14, heart('#ff8fab')],
    [40, 150, 40, 10, heart('#b892ff')],
    [330, 230, 34, 0, sparkle('#ff8fab')],
    [130, 220, 70, 8, nail('#b892ff')],
    [590, 380, 32, 12, heart('#ff5d8f')],
    [400, 150, 24, 0, dot('#f4c95d')],
    [20, 30, 24, 0, dot('#ff8fab')],
  ]),
  coffeepop: illustration('#f8ead8', 0.5, [
    [520, 80, 124, 10, takeaway],
    [80, 330, 112, -8, mug],
    [460, 330, 96, 0, croissant],
    [230, 380, 70, 16, donut],
    [200, 40, 40, 30, bean],
    [40, 150, 36, -20, bean],
    [580, 220, 38, 50, bean],
    [340, 30, 36, -40, bean],
    [330, 230, 32, 10, bean],
    [140, 210, 60, -12, donut],
    [590, 390, 30, 0, heart('#ff7b54')],
  ]),
  carnival: illustration('#fffaf0', 0.55, [
    [530, 70, 92, 12, star('#ffd23f')],
    [80, 340, 90, 0, smiley],
    [470, 340, 80, -10, heart('#ff5d8f')],
    [300, 395, 80, 0, zigzag('#4cc9f0')],
    [200, 40, 56, 0, squiggle('#6cc04a')],
    [40, 150, 46, 0, ring('#b892ff')],
    [580, 225, 46, 20, triangle('#ff7b54')],
    [350, 30, 40, -16, star('#4cc9f0')],
    [230, 260, 36, 0, ring('#ffd23f')],
    [380, 200, 34, 30, triangle('#6cc04a')],
    [140, 220, 40, 0, star('#ff8fab')],
    [590, 395, 26, 0, dot('#ff5d8f')],
    [20, 30, 26, 0, dot('#4cc9f0')],
  ]),
};
