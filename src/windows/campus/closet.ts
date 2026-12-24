/* closet — what you're wearing: which of the people's outfits (humans.ts),
   whose hair, and the colours of your skin, hair, top and bottom. Picked in
   the closet panel, kept in localStorage like the garage's ride. To other
   people on the campus you're a ghost in it, your top the ghost's own colour
   (Visitors.tsx). */

export type Build = 'm' | 'f';

/** One of the baked figures: people.py's name for it, and whose build */
export type Baked = { build: Build; model: string };

/** The outfits people.py bakes, by the name and sex it gives each (its
    tee and shorts is left out: worn by you, its legs come out torn) */
export const FITS = {
  jacket: { label: 'Jacket', build: 'm', model: 'jacket' },
  tee: { label: 'Tee', build: 'm', model: 'tee-jeans' },
  crew: { label: 'Crew', build: 'm', model: 'white-tee' },
  shirt: { label: 'Shirt', build: 'm', model: 'shirt' },
  polo: { label: 'Polo', build: 'm', model: 'polo-cargo' },
  jeans: { label: 'Tee', build: 'f', model: 'tee-jeans' },
  sport: { label: 'Sport', build: 'f', model: 'sport' },
  sweater: { label: 'Sweater', build: 'f', model: 'sweater' },
} as const satisfies Record<string, Baked & { label: string }>;
export type Fit = keyof typeof FITS;

/** Hair comes baked with an outfit: each style is the hair of one of them */
export const HAIRS = {
  swept: { label: 'Swept', build: 'm', model: 'jacket' },
  crop: { label: 'Crop', build: 'm', model: 'tee-jeans' },
  short: { label: 'Short', build: 'm', model: 'white-tee' },
  tidy: { label: 'Tidy', build: 'm', model: 'polo-cargo' },
  afro: { label: 'Afro', build: 'm', model: 'shirt' },
  bob: { label: 'Bob', build: 'f', model: 'tee-shorts' },
  ponytail: { label: 'Ponytail', build: 'f', model: 'tee-jeans' },
  braid: { label: 'Braid', build: 'f', model: 'sweater' },
  long: { label: 'Long', build: 'f', model: 'sport' },
} as const satisfies Record<string, Baked & { label: string }>;
export type Hair = keyof typeof HAIRS;

export const BUILD_LABEL: Record<Build, string> = { m: 'Him', f: 'Her' };

/** The fits a build can wear, as a Segmented's options */
export function fitsFor(build: Build): Partial<Record<Fit, string>> {
  const out: Partial<Record<Fit, string>> = {};
  for (const k of Object.keys(FITS) as Fit[]) if (FITS[k].build === build) out[k] = FITS[k].label;
  return out;
}

export const HAIR_LABEL = Object.fromEntries((Object.keys(HAIRS) as Hair[]).map((k) => [k, HAIRS[k].label])) as Record<Hair, string>;

/** The swatches: a colour and what to call it */
export type Swatch = readonly [hex: string, name: string];
export const SKIN_TONES: Swatch[] = [
  ['#f4d3bb', 'Porcelain'],
  ['#e8bd9d', 'Fair'],
  ['#d9a684', 'Warm'],
  ['#c8977a', 'Tan'],
  ['#b07a55', 'Honey'],
  ['#8d5a3b', 'Brown'],
  ['#6b4329', 'Deep brown'],
  ['#4a2d1c', 'Ebony'],
];
export const HAIR_COLOURS: Swatch[] = [
  ['#1c1613', 'Black'],
  ['#3a2416', 'Dark brown'],
  ['#6b4226', 'Brown'],
  ['#a5642e', 'Auburn'],
  ['#d7b16b', 'Blond'],
  ['#c9c9c9', 'Silver'],
  ['#c41230', 'Red'],
  ['#2f6fd0', 'Blue'],
  ['#e36bb0', 'Pink'],
];
export const TOP_COLOURS: Swatch[] = [
  ['#a01b2e', 'Carnegie red'],
  ['#ececec', 'White'],
  ['#22252b', 'Black'],
  ['#6f7783', 'Grey'],
  ['#1f4f8b', 'Navy'],
  ['#2a9d8f', 'Teal'],
  ['#3a8f4f', 'Green'],
  ['#e4a72b', 'Gold'],
  ['#6c3fa0', 'Purple'],
  ['#ef7aa0', 'Pink'],
];
export const BOTTOM_COLOURS: Swatch[] = [
  ['#2e4164', 'Denim'],
  ['#7d9cc4', 'Light wash'],
  ['#22252b', 'Black'],
  ['#5d6470', 'Charcoal'],
  ['#b9a27c', 'Khaki'],
  ['#5b4636', 'Brown'],
  ['#4d5a3a', 'Olive'],
  ['#e3ded3', 'Cream'],
];

export type Closet = {
  fit: Fit;
  hair: Hair;
  /** colours, as #rrggbb */
  skin: string;
  hairColour: string;
  top: string;
  bottom: string;
  /** the backpack (the jetpack goes on either way) */
  pack: boolean;
};

/** As you arrive: the red hoodie and jeans */
export const DEFAULT_CLOSET: Closet = {
  fit: 'jacket',
  hair: 'swept',
  skin: '#c8977a',
  hairColour: '#1c1613',
  top: '#a01b2e',
  bottom: '#2e4164',
  pack: true,
};

const KEY = 'andyos-campus-closet-v1';
const HEX = /^#[0-9a-f]{6}$/i;
const own = (o: object, k: unknown): boolean => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);

/** A closet made safe: every part one of the choices, or the default's */
export function cleanCloset(raw: unknown): Closet {
  const c = { ...DEFAULT_CLOSET };
  if (!raw || typeof raw !== 'object') return c;
  const r = raw as Record<string, unknown>;
  if (own(FITS, r.fit)) c.fit = r.fit as Fit;
  if (own(HAIRS, r.hair)) c.hair = r.hair as Hair;
  for (const k of ['skin', 'hairColour', 'top', 'bottom'] as const) {
    const v = r[k];
    if (typeof v === 'string' && HEX.test(v)) c[k] = v.toLowerCase();
  }
  if (typeof r.pack === 'boolean') c.pack = r.pack;
  return c;
}

export function loadCloset(): Closet {
  try {
    return cleanCloset(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return { ...DEFAULT_CLOSET };
  }
}

export function saveCloset(c: Closet) {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* private mode: for this visit only */
  }
}
