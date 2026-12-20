/* photo — photo mode: the HUD goes, the world can be stopped, and the
   camera comes loose to fly anywhere (WASD along the view, Space or E up,
   Q or C down, Shift faster, the mouse to look, the wheel to zoom). A look
   grades the picture, and the shutter saves the frame as drawn.

   Also links that share a view of campus: where the camera is, which way it
   looks, the time of day, and (from photo mode) the zoom and the look. */

import { TIME_LABEL, type Season, type TimeOfDay } from './graphics';

export type Look = 'natural' | 'vivid' | 'mono' | 'golden' | 'cool' | 'film';

/** How each look grades the picture, in display space after tone mapping */
export type Grade = { sat: number; warm: number; contrast: number; fade: number; grain: number };

export const LOOKS: Record<Look, Grade & { label: string }> = {
  natural: { label: 'Natural', sat: 1, warm: 0, contrast: 1, fade: 0, grain: 0 },
  vivid: { label: 'Vivid', sat: 1.3, warm: 0.04, contrast: 1.1, fade: 0, grain: 0 },
  mono: { label: 'Black & white', sat: 0, warm: 0, contrast: 1.18, fade: 0.02, grain: 0.22 },
  golden: { label: 'Golden', sat: 1.08, warm: 0.5, contrast: 1.04, fade: 0.03, grain: 0 },
  cool: { label: 'Cool', sat: 0.92, warm: -0.42, contrast: 1.04, fade: 0.02, grain: 0 },
  film: { label: 'Film', sat: 0.84, warm: 0.16, contrast: 1.06, fade: 0.08, grain: 0.32 },
};

export const LOOK_LABEL = Object.fromEntries(Object.entries(LOOKS).map(([k, v]) => [k, v.label])) as Record<Look, string>;

/** Zoom, as the field of view in degrees */
export const PHOTO_FOV: [number, number] = [15, 100];

export const photo = {
  on: false,
  /** take the camera from wherever the view is, on the next frame */
  fresh: false,
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  pitch: 0,
  fov: 60,
  look: 'natural' as Look,
  /** a picture asked for: called with it once the next frame is drawn */
  shutter: null as ((shot: Blob | null) => void) | null,
};

/** The grade to draw with now (photo mode's look, or none) */
export const gradeNow = (): Grade => LOOKS[photo.on ? photo.look : 'natural'];

/* --- Links ------------------------------------------------------------------- */

export type SharedView = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** open in photo mode, with the camera exactly here */
  photo: boolean;
  fov?: number;
  time?: TimeOfDay;
  season?: Season;
  look?: Look;
};

const KEYS = ['at', 'photo', 'fov', 'time', 'season', 'look'];
const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];

export function shareLink(v: SharedView): string {
  const q = new URLSearchParams();
  q.set('at', [v.x, v.y, v.z].map((n) => n.toFixed(1)).concat([v.yaw, v.pitch].map((n) => n.toFixed(3))).join(','));
  if (v.photo) q.set('photo', '1');
  if (v.fov !== undefined) q.set('fov', String(Math.round(v.fov)));
  if (v.time) q.set('time', v.time);
  if (v.season) q.set('season', v.season);
  if (v.look && v.look !== 'natural') q.set('look', v.look);
  return `${window.location.origin}${import.meta.env.BASE_URL}cmu/?${q.toString().replace(/%2C/g, ',')}`;
}

/** Take a shared view out of a query once it's been used */
export function forgetSharedView(q: URLSearchParams) {
  for (const k of KEYS) q.delete(k);
}

/** The shared view in a link's query, if it holds one */
export function readSharedView(q: URLSearchParams): SharedView | null {
  const at = q.get('at')?.split(',').map(Number);
  const time = q.get('time') ?? '';
  const season = q.get('season') ?? '';
  const look = q.get('look') ?? '';
  const fov = Number(q.get('fov'));
  const isPhoto = q.get('photo') === '1';
  if (!at || at.length !== 5 || at.some((n) => !Number.isFinite(n))) return null;
  const [x, y, z, yaw, pitch] = at;
  // somewhere on (or over) the campus, or one of the worlds set down round it (outskirts.ts)
  if (Math.abs(x) > 60000 || Math.abs(z) > 60000 || Math.abs(y) > 3000) return null;
  return {
    x,
    y,
    z,
    yaw,
    pitch: Math.max(-1.55, Math.min(1.55, pitch)),
    photo: isPhoto,
    fov: fov >= PHOTO_FOV[0] && fov <= PHOTO_FOV[1] ? fov : undefined,
    time: Object.prototype.hasOwnProperty.call(TIME_LABEL, time) ? (time as TimeOfDay) : undefined,
    season: SEASONS.find((x) => x === season),
    look: Object.prototype.hasOwnProperty.call(LOOKS, look) ? (look as Look) : undefined,
  };
}
