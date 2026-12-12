import type { MenuStyle } from './menu-theme.js';

/** The drawn parts of the menu styles. All take their colors from the --m-* variables. */
const hidden = { 'aria-hidden': true, focusable: false } as const;

/** Photo Menu: the colored top with a hand-cut lower edge. */
export const WaveTop = () => (
  <svg {...hidden} className="mv-wave" viewBox="0 0 390 112" preserveAspectRatio="none">
    <path
      fill="var(--m-band)"
      d="M0 0H390V80C362 70 346 92 316 94 276 96 262 80 226 82 190 84 170 100 128 102 84 102 60 92 34 100 18 104 8 106 0 110Z"
    />
  </svg>
);
/** Photo Menu: the shape behind each category name. */
export const Band = () => (
  <svg {...hidden} className="mv-wave" viewBox="0 0 390 96" preserveAspectRatio="none">
    <path
      fill="var(--m-band)"
      d="M0 24C20 2 60 4 110 4 180 2 230 8 300 4 350 0 376 6 390 22V82C330 68 280 70 216 80 150 92 90 76 50 86 26 92 12 92 0 94Z"
    />
  </svg>
);
export const Spark = () => (
  <svg
    {...hidden}
    className="mv-spark"
    viewBox="0 0 30 34"
    fill="none"
    stroke="currentColor"
    strokeWidth="3.2"
    strokeLinecap="round"
  >
    <path d="M5 12 2 3M13 17 22 7M17 26 28 23" />
  </svg>
);
/** The paper corner the shop name or logo sits on, over a colored top or a photo. */
export const CornerTab = () => (
  <svg {...hidden} className="mv-tab" viewBox="0 0 174 126" preserveAspectRatio="none">
    <path
      fill="var(--m-paper)"
      d="M0 0H168C162 46 140 82 104 94 78 102 52 94 30 100 14 104 6 112 0 122Z"
    />
  </svg>
);

const blobs = [
  'M48 20C82-4 138 2 158 34 170 56 160 78 172 104 188 136 176 166 144 172 122 176 106 166 84 172 52 180 16 178 8 146 0 118 22 102 26 76 28 54 26 36 48 20Z',
  'M22 52C40 34 70 38 96 22 124 4 160 8 174 40 184 64 178 96 178 120 178 150 154 170 122 174 92 178 62 170 36 162 10 152 4 128 8 108 12 86 4 70 22 52Z',
  'M34 30C62 4 118 2 148 14 176 26 180 52 168 78 160 100 176 116 180 138 186 164 158 182 126 174 100 168 78 164 52 168 18 172 4 148 6 112 8 78 12 50 34 30Z',
  'M66 18C100 2 150 2 170 28 186 52 178 78 174 104 170 130 182 148 164 166 148 180 116 170 88 172 62 176 46 168 34 150 18 132 2 118 6 94 12 60 38 32 66 18Z',
];
/** A soft shape behind a product; four shapes and two colors take turns. */
export const Blob = ({ at }: { at: number }) => (
  <svg {...hidden} className="mv-blob" viewBox="0 0 184 182" preserveAspectRatio="none">
    <path d={blobs[at % 4]} fill={`var(--m-blob-${[1, 2, 2, 1][at % 4]})`} />
  </svg>
);

/** House Picks without a cover photo: a wall, window light, and a stand for the product. */
export const Scene = ({ id, stand }: { id: string; stand: boolean }) => (
  <svg {...hidden} className="mv-scene" viewBox="0 0 390 332" preserveAspectRatio="xMidYMax slice">
    <defs>
      <linearGradient id={id + 'w'} x1="0" y1="0" x2="1" y2="1">
        <stop stopColor="#000" stopOpacity=".28" />
        <stop offset=".6" stopColor="#fff" stopOpacity=".1" />
        <stop offset="1" stopColor="#000" stopOpacity=".2" />
      </linearGradient>
      <linearGradient id={id + 't'} x1="0" y1="0" x2="1" y2="1">
        <stop stopColor="#F3E3CF" stopOpacity=".16" />
        <stop offset="1" stopColor="#F3E3CF" stopOpacity=".8" />
      </linearGradient>
      <filter id={id + 'b'}>
        <feGaussianBlur stdDeviation="9" />
      </filter>
    </defs>
    <rect width="390" height="332" fill="var(--m-cover)" />
    <rect width="390" height="332" fill={`url(#${id}w)`} />
    <g fill="#FFE9C8" opacity=".14" filter={`url(#${id}b)`}>
      <path d="M150 0h60L390 190v70z" />
      <path d="M250 0h34l106 110v36z" />
    </g>
    {stand && (
      <>
        <path d="M0 324 390 214V332H0z" fill={`url(#${id}t)`} />
        <ellipse
          cx="292"
          cy="302"
          rx="96"
          ry="20"
          fill="#000"
          opacity=".28"
          filter={`url(#${id}b)`}
        />
        <path d="M196 280v14c0 13 38 24 85 24s85-11 85-24v-14z" fill="#CDB79E" />
        <ellipse cx="281" cy="280" rx="85" ry="22" fill="#EBDBC6" />
      </>
    )}
  </svg>
);

export const Ticket = () => (
  <svg {...hidden} className="mv-ticket" viewBox="0 0 350 54" preserveAspectRatio="none">
    <path
      fill="var(--m-band)"
      d="M8 0H342C342 5 345 8 350 8V18C344 19 341 23 341 27S344 35 350 36V46C345 46 342 49 342 54H8C8 49 5 46 0 46V36C6 35 9 31 9 27S6 19 0 18V8C5 8 8 5 8 0Z"
    />
  </svg>
);

const icons = {
  gift: 'M4 12h18v11H4zM2.500 7.500h21V12h-21zM13 7.500V23M13 7.500C9 7.500 5.500 6 7 3.500S12 3 13 7.500c1-4.500 4.500-6.500 6-4S17 7.500 13 7.500',
  search: 'M11.500 4a7.500 7.500 0 1 0 0 15 7.500 7.500 0 0 0 0-15M17 17l6 6',
  close: 'M6 6l14 14M20 6 6 20',
  plus: 'M13 5v16M5 13h16',
  minus: 'M5 13h16',
  chevron: 'M7 10l6 6 6-6',
  arrow: 'M5 13h16M15 7l6 6-6 6',
  back: 'M16 6l-7 7 7 7',
  grid: 'M5 5h6v6H5zM15 5h6v6h-6zM5 15h6v6H5zM15 15h6v6h-6z',
  check: 'M6 13.500l4.500 4.500L20 8',
  heart:
    'M13 21S4 15.500 4 9.500A4.500 4.500 0 0 1 13 7.500a4.500 4.500 0 0 1 9 2C22 15.500 13 21 13 21z',
  undo: 'M9 6 5 10l4 4M5 10h10a5 5 0 0 1 0 10h-3',
  bag: 'M6 9h14l-1 13H7zM9.500 9V7.500a3.500 3.500 0 0 1 7 0V9',
  cold: 'M6.500 10h13M8 10l1.400 12h7.200L18 10M8.500 10c0-3 2-4.500 4.500-4.500S17.500 7 17.500 10M13 5.500 15 2h3',
  hot: 'M5 12h13v5a5 5 0 0 1-5 5h-3a5 5 0 0 1-5-5zM18 13.500h1.500a2.500 2.500 0 0 1 0 5H18M9 3.500c-1 1.500 1 2.500 0 4M13 3.500c-1 1.500 1 2.500 0 4',
  leaf: 'M5 21C5 11 10 5 21 5c0 11-6 16-16 16zM5 21l9-9',
  bakery: 'M3 16c2-6 6-9 10-9s8 3 10 9l-4 2-2-5-4 6-4-6-2 5z',
  fruit: 'M13 9a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13M13 9c0-3 2-4.500 4.500-4.500',
  food: 'M4 13a9 6 0 0 1 18 0zM3.500 16.500h19M5 20h16',
  dessert: 'M4 21h18v-8L4 9zM4 15l18 2M13 7V4',
  star: 'M13 4l2.700 5.600 6.100.800-4.500 4.200 1.100 6.100L13 17.800 7.600 20.700l1.100-6.100-4.500-4.200 6.100-.800z',
} as const;
export type MenuIconName = keyof typeof icons;
export const MenuIcon = ({ name, size = 24 }: { name: MenuIconName; size?: number }) => (
  <svg
    {...hidden}
    width={size}
    height={size}
    viewBox="0 0 26 26"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d={icons[name]} />
  </svg>
);

/** A small drawing of a style in the shop's colors, for the template picker. */
export const StyleSketch = ({ style }: { style: MenuStyle }) => (
  <svg {...hidden} className="me-sketch" viewBox="0 0 90 120">
    <rect width="90" height="120" rx="8" fill="var(--m-surface)" />
    {style === 'photo' && (
      <>
        <path
          fill="var(--m-band)"
          d="M8 0H82a8 8 0 0 1 8 8V22C74 18 66 28 46 24S16 26 0 30V8a8 8 0 0 1 8-8Z"
        />
        <path fill="var(--m-blob-1)" d="M12 46c8-9 24-8 28 2s2 22-8 26-22 0-24-9 0-14 4-19Z" />
        <path fill="var(--m-blob-2)" d="M54 44c10-6 24-3 27 7s0 22-10 24-22-2-24-11 0-16 7-20Z" />
        <path fill="var(--m-cover)" d="M17 50h16l-3 22H20zM58 50h16l-3 22H61z" />
        <path
          stroke="var(--m-text)"
          strokeWidth="3"
          strokeLinecap="round"
          d="M14 86h20M19 94h10M56 86h20M61 94h10"
        />
      </>
    )}
    {style === 'price' && (
      <>
        <path stroke="var(--m-ink)" strokeWidth="8" strokeLinecap="round" d="M30 22h30M24 36h42" />
        <path stroke="var(--m-ink)" strokeWidth="3" d="M10 60h24M10 74h32M10 88h20M10 102h28" />
        <path
          stroke="var(--m-ink)"
          strokeWidth="1.5"
          strokeDasharray="1.5 3"
          d="M38 60h26M46 74h18M34 88h30M42 102h22"
        />
        <path stroke="var(--m-ink)" strokeWidth="3" d="M68 60h12M68 74h12M68 88h12M68 102h12" />
      </>
    )}
    {style === 'picks' && (
      <>
        <path fill="var(--m-cover)" d="M8 0H82a8 8 0 0 1 8 8V52H0V8a8 8 0 0 1 8-8Z" />
        <path fill="var(--m-paper)" d="M8 0H36C34 14 24 18 0 20V8a8 8 0 0 1 8-8Z" />
        <path fill="var(--m-blob-2)" d="M58 12h22l-4 34H62z" />
        <path stroke="#fff" strokeWidth="4" strokeLinecap="round" d="M10 32h30M10 41h18" />
        <rect x="6" y="60" width="78" height="54" rx="6" fill="var(--m-card)" />
        <path
          stroke="var(--m-text)"
          strokeWidth="3"
          strokeLinecap="round"
          d="M32 73h28M32 100h22"
        />
        <path fill="var(--m-blob-1)" d="M13 65h12l-2 16h-8zM13 92h12l-2 16h-8z" />
      </>
    )}
    {style === 'carousel' && (
      <>
        <rect x="22" y="8" width="20" height="8" rx="4" fill="var(--m-band)" />
        <rect x="48" y="8" width="20" height="8" rx="4" fill="var(--m-card)" />
        <path fill="var(--m-blob-1)" d="M2 40h12l-2 22H4zM76 40h12l-2 22h-8z" />
        <ellipse cx="45" cy="70" rx="22" ry="6" fill="var(--m-blob-2)" />
        <path fill="var(--m-cover)" d="M33 28h24l-4 40H37z" />
        <path stroke="var(--m-text)" strokeWidth="5" strokeLinecap="round" d="M26 86h38" />
        <rect x="32" y="93" width="26" height="7" rx="3.5" fill="var(--m-band)" />
        <rect x="18" y="106" width="54" height="9" rx="4.5" fill="var(--m-band)" />
      </>
    )}
    {style === 'accordion' && (
      <>
        <path stroke="var(--m-heading-ink)" strokeWidth="6" strokeLinecap="round" d="M24 13h42" />
        <rect x="6" y="24" width="78" height="44" rx="7" fill="var(--m-pastel-1)" />
        <rect x="10" y="38" width="70" height="26" rx="5" fill="var(--m-card)" />
        <path
          stroke="var(--m-text)"
          strokeWidth="3"
          strokeLinecap="round"
          d="M12 31h24M24 46h26M24 56h20"
        />
        <path fill="var(--m-blob-1)" d="M14 43h7l-1 8h-5zM14 53h7l-1 8h-5z" />
        <rect x="6" y="72" width="78" height="13" rx="6" fill="var(--m-pastel-2)" />
        <rect x="6" y="88" width="78" height="13" rx="6" fill="var(--m-pastel-3)" />
        <rect x="6" y="104" width="78" height="13" rx="6" fill="var(--m-pastel-4)" />
      </>
    )}
    {style === 'build' && (
      <>
        <path stroke="var(--m-line)" strokeWidth="2" d="M20 12h50" />
        <circle cx="20" cy="12" r="5" fill="var(--m-band)" />
        <circle cx="45" cy="12" r="5" fill="var(--m-band)" />
        <circle
          cx="70"
          cy="12"
          r="5"
          fill="var(--m-surface)"
          stroke="var(--m-text)"
          strokeWidth="1.5"
        />
        <path fill="var(--m-cover)" d="M33 24h24l-4 36H37z" />
        <path stroke="var(--m-text)" strokeWidth="5" strokeLinecap="round" d="M28 70h34" />
        <rect
          x="8"
          y="80"
          width="22"
          height="20"
          rx="4"
          fill="none"
          stroke="var(--m-text)"
          strokeWidth="1.5"
        />
        <rect x="34" y="80" width="22" height="20" rx="4" fill="var(--m-band)" />
        <rect
          x="60"
          y="80"
          width="22"
          height="20"
          rx="4"
          fill="none"
          stroke="var(--m-text)"
          strokeWidth="1.5"
        />
        <rect x="8" y="106" width="74" height="9" rx="4.5" fill="var(--m-band)" />
      </>
    )}
    {style === 'stories' && (
      <>
        <rect width="90" height="120" rx="8" fill="var(--m-cover)" />
        <path stroke="#fff" strokeWidth="2" strokeLinecap="round" d="M8 6h20M34 6h20M60 6h22" />
        <path stroke="#fff" strokeOpacity=".4" strokeWidth="2" strokeLinecap="round" d="M60 6h22" />
        <path fill="var(--m-blob-2)" d="M30 26h30l-5 50H35z" />
        <path stroke="#fff" strokeWidth="6" strokeLinecap="round" d="M10 88h40" />
        <path stroke="#fff" strokeWidth="3" strokeLinecap="round" d="M10 97h18" />
        <rect x="8" y="105" width="56" height="10" rx="5" fill="#fff" />
        <circle cx="76" cy="110" r="6" fill="none" stroke="#fff" strokeWidth="1.5" />
      </>
    )}
    {style === 'sidebar' && (
      <>
        <path fill="var(--m-band)" d="M8 0H22V120H8a8 8 0 0 1-8-8V8a8 8 0 0 1 8-8Z" />
        <rect x="3" y="10" width="16" height="16" rx="4" fill="var(--m-surface)" />
        <circle cx="11" cy="38" r="3" fill="var(--m-on-band)" />
        <circle cx="11" cy="52" r="3" fill="var(--m-on-band)" />
        <circle cx="11" cy="66" r="3" fill="var(--m-on-band)" />
        <rect x="27" y="8" width="58" height="28" rx="10" fill="var(--m-pastel-1)" />
        <rect x="27" y="40" width="58" height="28" rx="10" fill="var(--m-pastel-2)" />
        <rect x="27" y="72" width="58" height="28" rx="10" fill="var(--m-pastel-3)" />
        <path fill="var(--m-cover)" d="M31 13h12l-2 18h-8zM31 45h12l-2 18h-8zM31 77h12l-2 18h-8z" />
        <path
          stroke="var(--m-text)"
          strokeWidth="3"
          strokeLinecap="round"
          d="M50 17h28M50 49h24M50 81h28"
        />
        <rect
          x="27"
          y="106"
          width="58"
          height="9"
          rx="4.5"
          fill="none"
          stroke="var(--m-band)"
          strokeWidth="1.5"
        />
      </>
    )}
    {style === 'explore' && (
      <>
        <path stroke="var(--m-heading-ink)" strokeWidth="6" strokeLinecap="round" d="M8 12h34" />
        <rect
          x="6"
          y="20"
          width="78"
          height="9"
          rx="4.5"
          fill="var(--m-card)"
          stroke="var(--m-line)"
        />
        <path stroke="var(--m-text)" strokeWidth="3" strokeLinecap="round" d="M8 39h28" />
        <rect x="6" y="44" width="64" height="30" rx="6" fill="var(--m-blob-1)" />
        <rect x="6" y="66" width="64" height="8" rx="3" fill="var(--m-cover)" />
        <rect x="74" y="44" width="16" height="30" rx="6" fill="var(--m-blob-2)" />
        <path stroke="var(--m-text)" strokeWidth="3" strokeLinecap="round" d="M8 85h24" />
        <rect x="6" y="90" width="64" height="26" rx="6" fill="var(--m-blob-2)" />
        <rect x="74" y="90" width="16" height="26" rx="6" fill="var(--m-blob-1)" />
      </>
    )}
    {style === 'swipe' && (
      <>
        <rect x="22" y="8" width="20" height="7" rx="3.5" fill="var(--m-band)" />
        <rect x="48" y="8" width="20" height="7" rx="3.5" fill="var(--m-card)" />
        <rect
          x="16"
          y="24"
          width="58"
          height="72"
          rx="9"
          fill="var(--m-blob-2)"
          transform="rotate(-6 45 60)"
        />
        <rect
          x="16"
          y="22"
          width="58"
          height="72"
          rx="9"
          fill="var(--m-card)"
          stroke="var(--m-line)"
        />
        <path fill="var(--m-cover)" d="M35 30h20l-3 38H38z" />
        <path stroke="var(--m-text)" strokeWidth="4" strokeLinecap="round" d="M26 80h30" />
        <circle cx="28" cy="107" r="8" fill="var(--m-card)" stroke="var(--m-line)" />
        <circle cx="62" cy="107" r="8" fill="var(--m-band)" />
      </>
    )}
  </svg>
);
