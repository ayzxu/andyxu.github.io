/* graphics — the campus's own settings (how hard to push the graphics
   card, the time of day, where the camera sits, and the view settings a
   game would have: field of view, view bobbing, vignette, sharpness, texture
   filtering, render distance, brightness, mouse sensitivity; kept in
   localStorage so a return visit looks the same), and the light for each time of day: where
   the sun or the moon is, the colour of its light and of the sky, the haze,
   the exposure, and how dark it is, which turns on the windows, the street
   lamps and the stars. Pittsburgh, more or less, in whichever season: low
   white winter sun over snow, a warmer autumn, a fresh spring. */

import { useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { FPS_CAPS, type FpsCap } from './frameCap';

export type Quality = 'balanced' | 'high' | 'ultra' | 'uber';
export type TimeOfDay = 'morning' | 'afternoon' | 'golden' | 'night';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
/** 'today' follows the calendar: snow from December to February */
export type SeasonSetting = 'today' | Season;
export type View = 'behind' | 'eyes';

export type Anisotropy = 1 | 2 | 4 | 8 | 16;

/** The water: flat, with waves on it, mirroring what's beside it too, or answering whatever's in it as well (baySea.ts, ripples.ts) */
export type WaterSetting = 'simple' | 'waves' | 'reflections' | 'physics';
export const WATER_LABEL: Record<WaterSetting, string> = { simple: 'Simple', waves: 'Waves', reflections: 'Reflections', physics: 'Physics' };

/** What goes down the side of the view: everything, what people say, who's waiting for a game, or nothing */
export const FEED_SETTINGS = ['all', 'chat', 'games', 'off'] as const;
export type FeedSetting = (typeof FEED_SETTINGS)[number];

export type CampusGraphics = {
  quality: Quality;
  time: TimeOfDay;
  season: SeasonSetting;
  view: View;
  /** vertical field of view, degrees */
  fov: number;
  /** how much the view widens with speed and boosts, 0…1 */
  fovEffects: number;
  /** the camera sways with each step */
  bobbing: boolean;
  /** darkening toward the corners, 0…1 */
  vignette: number;
  /** contrast-adaptive sharpening, 0…1 */
  sharpness: number;
  /** anisotropic texture filtering */
  aniso: Anisotropy;
  /** how far you can see, metres */
  distance: number;
  /** 0 moody … 0.5 normal … 1 bright */
  brightness: number;
  /** 0…1, 0.5 is normal */
  sensitivity: number;
  invertY: boolean;
  clouds: boolean;
  water: WaterSetting;
  /** the fog that comes in through the Golden Gate */
  seaFog: boolean;
  showFps: boolean;
  /** frames a second at most, 0 for as many as the screen shows */
  fpsCap: FpsCap;
  /** highlights brighter than white, where the screen has them (hdr.ts) */
  hdr: boolean;
  /** the map in the corner */
  radar: boolean;
  /** splashes of it when someone's run over, or you come off something */
  blood: boolean;
  /** a game's best plays, shown again */
  replays: boolean;
  /** what other people on the campus say, over their heads */
  chat: boolean;
  /** which of it, and of what's going on, goes down the side of the view (feed.ts) */
  feed: FeedSetting;
  /** 0 silent … 1 full */
  volume: number;
  /** the buskers' music, against the rest: 0 off … 1 full */
  music: number;
};

export type QualitySpec = {
  /** device-pixel-ratio range for the canvas */
  dpr: [number, number];
  /** ambient occlusion, and the fraction of full resolution it runs at (never finer than the page's own pixels: Effects.tsx) */
  ao: number;
  /** multisampling on the main render */
  msaa: number;
  /** blades of grass around the walker */
  grass: number;
  /** shadow map size, and how many metres either side of the walker it covers */
  shadow: number;
  shadowSpan: number;
  /** people walking about (groups standing on the lawns come on top), and cars */
  crowd: number;
  traffic: number;
  /** people within this many metres are drawn in full detail */
  figures: number;
};

export const QUALITY: Record<Quality, QualitySpec> = {
  balanced: { dpr: [1, 1], ao: 0, msaa: 2, grass: 30000, shadow: 2048, shadowSpan: 90, crowd: 140, traffic: 30, figures: 10 },
  high: { dpr: [1, 1.5], ao: 0.5, msaa: 4, grass: 80000, shadow: 2048, shadowSpan: 110, crowd: 220, traffic: 44, figures: 16 },
  ultra: { dpr: [1, 2], ao: 1, msaa: 4, grass: 160000, shadow: 4096, shadowSpan: 150, crowd: 320, traffic: 64, figures: 24 },
  // everything there is, and the water's own physics with it (`forQuality`)
  uber: { dpr: [1, 2], ao: 1, msaa: 8, grass: 240000, shadow: 8192, shadowSpan: 220, crowd: 420, traffic: 84, figures: 36 },
};

export const QUALITY_LABEL: Record<Quality, string> = { balanced: 'Balanced', high: 'High', ultra: 'Ultra', uber: 'Uber' };

/** What else a quality sets when it's picked: Uber comes with the water's physics, and leaving it lets them go (they can be turned on by themselves) */
export const forQuality = (quality: Quality, was: Pick<CampusGraphics, 'quality' | 'water'>): Partial<CampusGraphics> =>
  quality === 'uber' ? { quality, water: 'physics' } : was.quality === 'uber' && was.water === 'physics' ? { quality, water: quality === 'ultra' ? 'reflections' : 'waves' } : { quality };
export const TIME_LABEL: Record<TimeOfDay, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  golden: 'Golden hour',
  night: 'Night',
};

export const SEASON_LABEL: Record<SeasonSetting, string> = {
  today: 'Today',
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

/** The season a setting means on a given day, in Pittsburgh */
export function seasonFor(setting: SeasonSetting, date = new Date()): Season {
  if (setting !== 'today') return setting;
  const m = date.getMonth();
  return m === 11 || m <= 1 ? 'winter' : m <= 4 ? 'spring' : m <= 7 ? 'summer' : 'autumn';
}

/** A place's weather, where it isn't Pittsburgh's: 'mild' never sees snow;
    'bay' doesn't either, and has the sea's own air (San Francisco) */
export type Climate = 'mild' | 'bay';

/** The season as it looks somewhere with a climate of its own. A mild
    winter (San Jose's) looks like spring: no snow, clear air, the lawns
    green from the rain. */
export function seasonIn(season: Season, climate?: Climate): Season {
  return climate && season === 'winter' ? 'spring' : season;
}

export const ANISO_LABEL: Record<`${Anisotropy}`, string> = { 1: 'Off', 2: '2×', 4: '4×', 8: '8×', 16: '16×' };

/** The ranges the sliders cover */
export const FOV_RANGE = [40, 110] as const;
export const DISTANCE_RANGE = [300, 3200] as const;

/** Mouse sensitivity as a multiplier: 0.5 is 1×, each end four times off */
export const sensitivityScale = (v: number) => Math.pow(4, (v - 0.5) * 2);
/** Brightness as a multiplier on the exposure */
export const brightnessScale = (v: number) => 0.62 + 0.76 * v;

const KEY = 'andyos-campus-v1';
/** Saved along with the settings. They're all kept together, so ones from
    before blood was off by default (no version) have it on whether or not
    anyone chose that: they start again with it off. */
const VERSION = 2;

function defaults(): CampusGraphics {
  const phone = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  const still = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    quality: phone ? 'balanced' : 'high',
    time: 'morning',
    season: 'today',
    view: 'behind',
    fov: 60,
    fovEffects: still ? 0 : 1,
    bobbing: !still,
    vignette: 0.35,
    sharpness: 0.3,
    aniso: 8,
    distance: DISTANCE_RANGE[1],
    brightness: 0.5,
    sensitivity: 0.5,
    invertY: false,
    clouds: true,
    water: phone ? 'simple' : 'waves',
    seaFog: true,
    showFps: false,
    fpsCap: 0,
    hdr: false,
    radar: true,
    blood: false,
    chat: true,
    feed: 'all',
    replays: true,
    volume: 0.7,
    music: 0.7,
  };
}

const clampTo = (v: unknown, lo: number, hi: number, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

function load(): CampusGraphics {
  const base = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof CampusGraphics | 'version', unknown>>;
    return {
      quality: typeof saved.quality === 'string' && Object.prototype.hasOwnProperty.call(QUALITY, saved.quality) ? (saved.quality as Quality) : base.quality,
      time: typeof saved.time === 'string' && Object.prototype.hasOwnProperty.call(TIME_LABEL, saved.time) ? (saved.time as TimeOfDay) : base.time,
      season: typeof saved.season === 'string' && Object.prototype.hasOwnProperty.call(SEASON_LABEL, saved.season) ? (saved.season as SeasonSetting) : base.season,
      view: saved.view === 'eyes' || saved.view === 'behind' ? saved.view : base.view,
      fov: clampTo(saved.fov, FOV_RANGE[0], FOV_RANGE[1], base.fov),
      fovEffects: clampTo(saved.fovEffects, 0, 1, base.fovEffects),
      bobbing: bool(saved.bobbing, base.bobbing),
      vignette: clampTo(saved.vignette, 0, 1, base.vignette),
      sharpness: clampTo(saved.sharpness, 0, 1, base.sharpness),
      aniso: ([1, 2, 4, 8, 16] as const).find((a) => a === saved.aniso) ?? base.aniso,
      distance: clampTo(saved.distance, DISTANCE_RANGE[0], DISTANCE_RANGE[1], base.distance),
      brightness: clampTo(saved.brightness, 0, 1, base.brightness),
      sensitivity: clampTo(saved.sensitivity, 0, 1, base.sensitivity),
      invertY: bool(saved.invertY, base.invertY),
      clouds: bool(saved.clouds, base.clouds),
      water: typeof saved.water === 'string' && Object.prototype.hasOwnProperty.call(WATER_LABEL, saved.water) ? (saved.water as WaterSetting) : base.water,
      seaFog: bool(saved.seaFog, base.seaFog),
      showFps: bool(saved.showFps, base.showFps),
      fpsCap: FPS_CAPS.find((n) => n === saved.fpsCap) ?? base.fpsCap,
      hdr: bool(saved.hdr, base.hdr),
      radar: bool(saved.radar, base.radar),
      blood: saved.version === VERSION ? bool(saved.blood, base.blood) : base.blood,
      chat: bool(saved.chat, base.chat),
      feed: FEED_SETTINGS.find((f) => f === saved.feed) ?? base.feed,
      replays: bool(saved.replays, base.replays),
      volume: clampTo(saved.volume, 0, 1, base.volume),
      music: clampTo(saved.music, 0, 1, base.music),
    };
  } catch {
    return base;
  }
}

/** The view settings back as they came */
export function resetViewSettings() {
  const d = defaults();
  setCampusGraphics({
    fov: d.fov,
    fovEffects: d.fovEffects,
    bobbing: d.bobbing,
    vignette: d.vignette,
    sharpness: d.sharpness,
    aniso: d.aniso,
    distance: d.distance,
    brightness: d.brightness,
    sensitivity: d.sensitivity,
    invertY: d.invertY,
    clouds: d.clouds,
    water: d.water,
    seaFog: d.seaFog,
    showFps: d.showFps,
    fpsCap: d.fpsCap,
    hdr: d.hdr,
    radar: d.radar,
    blood: d.blood,
    chat: d.chat,
    feed: d.feed,
    replays: d.replays,
  });
}

let current = load();
const listeners = new Set<() => void>();

export function getCampusGraphics(): CampusGraphics {
  return current;
}

export function setCampusGraphics(patch: Partial<CampusGraphics>) {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...current, version: VERSION }));
  } catch {
    /* private mode: keep it for this visit only */
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useCampusGraphics(): CampusGraphics {
  return useSyncExternalStore(subscribe, getCampusGraphics, getCampusGraphics);
}

/* --- Light for each time of day --------------------------------------------- */

export type Lighting = {
  /** unit vector toward the light that casts shadows (sun, or moon at night) */
  light: THREE.Vector3;
  lightColor: THREE.Color;
  lightIntensity: number;
  /** the sun as the sky shader draws it (below the horizon at night) */
  skySun: THREE.Vector3;
  turbidity: number;
  rayleigh: number;
  mie: number;
  mieG: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  envIntensity: number;
  fog: THREE.Color;
  fogNear: number;
  fogFar: number;
  exposure: number;
  /** 0 in daylight, 1 at night */
  night: number;
  /** bloom strength, and the HDR brightness where it starts */
  bloom: number;
  bloomThreshold: number;
  /** cloud cover in the sky shader, 0…1 */
  clouds: number;
  /** snow lying on the ground, 0…1 */
  snow: number;
};

/** Direction toward a body at an azimuth (degrees clockwise from north) and
    an elevation above the horizon. North is −z, east is +x. */
/** The way to something in the sky, a compass bearing and an elevation in degrees */
export function toward(azimuth: number, elevation: number): THREE.Vector3 {
  const a = THREE.MathUtils.degToRad(azimuth);
  const e = THREE.MathUtils.degToRad(elevation);
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).normalize();
}

const c = (s: string) => new THREE.Color(s);

const TIMES: Record<TimeOfDay, () => Lighting> = {
  morning: () => ({
    light: toward(138, 22),
    lightColor: c('#ffd9ae'),
    lightIntensity: 3.5,
    skySun: toward(138, 22),
    turbidity: 5,
    rayleigh: 1.6,
    mie: 0.004,
    mieG: 0.8,
    hemiSky: c('#ece4d6'),
    hemiGround: c('#7d7762'),
    hemiIntensity: 0.85,
    envIntensity: 0.42,
    fog: c('#d9dfe6'),
    fogNear: 260,
    fogFar: 2300,
    exposure: 0.68,
    night: 0,
    bloom: 0.16,
    bloomThreshold: 4.5,
    clouds: 0.38,
    snow: 0,
  }),
  afternoon: () => ({
    light: toward(172, 48),
    lightColor: c('#fff3e2'),
    lightIntensity: 4,
    skySun: toward(172, 48),
    turbidity: 4,
    rayleigh: 1.25,
    mie: 0.004,
    mieG: 0.82,
    hemiSky: c('#f0ebe0'),
    hemiGround: c('#847e68'),
    hemiIntensity: 1.05,
    envIntensity: 0.45,
    fog: c('#c6d5e6'),
    fogNear: 380,
    fogFar: 2900,
    exposure: 0.66,
    night: 0,
    bloom: 0.12,
    bloomThreshold: 5,
    clouds: 0.46,
    snow: 0,
  }),
  golden: () => ({
    light: toward(258, 7),
    lightColor: c('#ffb070'),
    lightIntensity: 3.3,
    skySun: toward(258, 4),
    turbidity: 5,
    rayleigh: 2.2,
    mie: 0.0035,
    mieG: 0.78,
    hemiSky: c('#ffcfa3'),
    hemiGround: c('#6a5446'),
    hemiIntensity: 0.6,
    envIntensity: 0.36,
    fog: c('#e7c3a1'),
    fogNear: 300,
    fogFar: 2300,
    exposure: 0.78,
    night: 0.18,
    bloom: 0.18,
    bloomThreshold: 4.5,
    clouds: 0.42,
    snow: 0,
  }),
  night: () => ({
    light: toward(150, 38),
    lightColor: c('#9db4ff'),
    lightIntensity: 0.55,
    skySun: toward(300, -14),
    turbidity: 2,
    rayleigh: 0.6,
    mie: 0.002,
    mieG: 0.8,
    hemiSky: c('#3d5590'),
    hemiGround: c('#24222b'),
    hemiIntensity: 0.9,
    envIntensity: 0.5,
    fog: c('#0b1224'),
    fogNear: 140,
    fogFar: 1500,
    exposure: 1.25,
    night: 1,
    bloom: 0.85,
    bloomThreshold: 0.8,
    clouds: 0.25,
    snow: 0,
  }),
};

/** A direction with its elevation scaled, keeping its bearing */
function lowered(v: THREE.Vector3, k: number): THREE.Vector3 {
  const e = Math.asin(THREE.MathUtils.clamp(v.y, -1, 1)) * k;
  const h = Math.hypot(v.x, v.z) || 1;
  return v.set((v.x / h) * Math.cos(e), Math.sin(e), (v.z / h) * Math.cos(e));
}

/** What each season does to the light of a time of day, in place */
function seasonal(l: Lighting, time: TimeOfDay, season: Season): Lighting {
  if (season === 'winter') {
    // the December sun stays low all day, whiter, often behind cloud
    const low = time === 'morning' ? 0.72 : time === 'afternoon' ? 0.6 : 1;
    lowered(l.light, low);
    lowered(l.skySun, low);
    const day = time !== 'night';
    l.lightColor.lerp(c(day ? '#fff6ec' : '#b6c8ff'), 0.45);
    l.lightIntensity *= day ? 0.95 : 1.1;
    l.clouds = Math.max(l.clouds, day ? 0.6 : 0.45);
    l.hemiSky.lerp(c(day ? '#d5dde8' : '#465c94'), 0.45);
    // snow under the sky: the ground tint goes cold and white (the light it
    // throws back up comes on top, see `bounce`)
    l.hemiGround.lerp(c(day ? '#a9adb3' : '#3d4255'), 0.7);
    l.hemiIntensity *= 1.15;
    l.envIntensity *= 1.2;
    l.fog.lerp(c(day ? '#e2e6eb' : '#141b2e'), 0.5);
    l.fogFar *= 0.85;
    l.snow = 1;
  } else if (season === 'autumn') {
    l.lightColor.lerp(c('#ffcf9a'), 0.15);
    l.hemiGround.lerp(c('#85704c'), 0.5);
    l.fog.lerp(c('#e4d8c8'), time === 'night' ? 0 : 0.2);
  } else if (season === 'spring') {
    l.hemiGround.lerp(c('#717d52'), 0.35);
    l.hemiSky.lerp(c('#cfe2ff'), time === 'night' ? 0 : 0.2);
  }
  return l;
}

export function lightingFor(time: TimeOfDay, season: Season = 'summer'): Lighting {
  return seasonal(TIMES[time](), time, season);
}

/** The light the sunlit ground throws back up, as a colour to add to the
    hemisphere's ground colour (which the hemisphere's intensity then scales):
    what lights a ceiling over an arcade, the underside of an eave or a
    bridge, the shady side of a wall. Paving and grass give back about a
    quarter of the sun, snow more than half. */
export function bounce(l: Lighting, out: THREE.Color): THREE.Color {
  const k = (l.lightIntensity * Math.max(0, l.light.y) * (0.24 + 0.36 * l.snow) * (1 - l.night)) / Math.max(0.05, l.hemiIntensity);
  // the paving's own grey takes some of the sun's colour out
  return out.copy(l.lightColor).lerp(GREY, 0.35).multiplyScalar(k);
}
const GREY = new THREE.Color(0.8, 0.8, 0.8);

/** Ease one lighting toward another, in place: a share k (0…1) of the way */
export function easeLighting(from: Lighting, to: Lighting, k: number) {
  from.light.lerp(to.light, k).normalize();
  from.skySun.lerp(to.skySun, k).normalize();
  from.lightColor.lerp(to.lightColor, k);
  from.hemiSky.lerp(to.hemiSky, k);
  from.hemiGround.lerp(to.hemiGround, k);
  from.fog.lerp(to.fog, k);
  for (const key of [
    'lightIntensity',
    'turbidity',
    'rayleigh',
    'mie',
    'mieG',
    'hemiIntensity',
    'envIntensity',
    'fogNear',
    'fogFar',
    'exposure',
    'night',
    'bloom',
    'bloomThreshold',
    'clouds',
    'snow',
  ] as const) {
    from[key] += (to[key] - from[key]) * k;
  }
}
