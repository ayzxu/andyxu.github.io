/* turbo — the boost in a sports car. Hold it and the compressor spools up
   (each car takes its own time about it), and while there's any left in the
   meter the car has more power and a higher top speed; let go, or run it
   dry, and it blows off with a hiss. The meter fills itself again after a
   moment, much faster in a drift, and a drift let go once it's charged a
   mini-turbo (drive.ts) tops it up as well: a lap of good corners pays for
   the straights. Run dry, it has to be let go and to fill part of the way
   before it'll go again, so it never stutters along on the dregs. */

export type TurboKit = {
  /** seconds a full meter lasts */
  lasts: number;
  /** seconds to spool right up */
  lag: number;
  /** at full spool: how many times the power, and how much higher the top speed (m/s) */
  power: number;
  top: number;
  /** seconds for an empty meter to fill by itself, and in a drift */
  fill: number;
  driftFill: number;
};

export type Turbo = {
  /** 0 empty … 1 full */
  meter: number;
  /** boosting */
  on: boolean;
  /** how far the compressor's spun up, 0 … 1 */
  spool: number;
  /** run dry: it won't go again till it's let go of, and part filled */
  dry: boolean;
  /** seconds since it was last on */
  idle: number;
};

/** Seconds after boosting before the meter starts to fill by itself */
const PAUSE = 0.6;
/** How full a meter that's been run dry must be to go again */
export const READY = 0.22;
/** What letting go of a drift adds, for each mini-turbo it charged */
export const DRIFT_BONUS = 0.12;
/** Any less spool than this and there's nothing to blow off */
const BLOW = 0.3;

export const initialTurbo = (): Turbo => ({ meter: 1, on: false, spool: 0, dry: false, idle: 9 });

/** Whether it would go if you asked now */
export const turboReady = (t: Turbo) => !t.dry && t.meter > 0;

/**
 * One frame. `want`: it's held on, in a car that can use it (on its wheels,
 * under power); `drifting` as you drive. Says what's to be heard: 'spool' as
 * it comes on, 'blow' as it goes off (how hard: `spool`, as it was).
 */
export function stepTurbo(t: Turbo, kit: TurboKit, want: boolean, held: boolean, drifting: boolean, dt: number): 'spool' | 'blow' | null {
  if (dt <= 0) return null;
  const was = t.on;
  if (t.dry && !held && t.meter >= READY) t.dry = false;
  t.on = want && turboReady(t);
  if (t.on) {
    t.meter -= dt / kit.lasts;
    t.idle = 0;
    if (t.meter <= 0) {
      t.meter = 0;
      t.dry = true;
      t.on = false;
    }
  } else t.idle += dt;
  if (!t.on) {
    if (drifting) t.meter += dt / kit.driftFill;
    else if (t.idle > PAUSE) t.meter += dt / kit.fill;
    t.meter = Math.min(1, t.meter);
  }
  const spun = t.spool;
  // up in the car's own time, down in a quarter of a second
  t.spool = t.on ? Math.min(1, t.spool + dt / kit.lag) : Math.max(0, t.spool - dt / 0.25);
  if (t.on && !was) return 'spool';
  return !t.on && was && spun > BLOW ? 'blow' : null;
}

/** A drift let go: what it charged goes in the meter too */
export function driftPays(t: Turbo, tier: number) {
  t.meter = Math.min(1, t.meter + DRIFT_BONUS * tier);
}
