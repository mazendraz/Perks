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
} as const;
export const MenuIcon = ({ name, size = 24 }: { name: keyof typeof icons; size?: number }) => (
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
export const StyleSketch = ({ style }: { style: 'photo' | 'price' | 'picks' }) => (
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
  </svg>
);
