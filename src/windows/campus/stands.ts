/* stands — the crowd at a penalty shootout, as a mood: how each end of it
   feels just now. The game (penalty.ts) says what's happened; the people in
   the stand (PenaltyStadium.tsx) and the noise they make (crowdNoise.ts)
   both go by this, so what you see and what you hear are the same crowd.
   Plain numbers, 0 … 1. */

export type Fans = 'us' | 'them';

export const stands = {
  on: false,
  /** your end and theirs: on their feet, and with their heads in their hands */
  joy: { us: 0, them: 0 },
  woe: { us: 0, them: 0 },
  /** holding their breath; the "ohhh" that climbs as a taker runs up; the
      drum, clapping and singing in between; and whistling at a taker */
  tense: 0,
  swell: 0,
  chant: 0,
  jeer: 0,
  /** cameras going off */
  flash: 0,
  /** counted up at every roar and every groan (how loud, whose), for the sounds that go off once */
  roars: 0,
  groans: 0,
  loud: 0,
  /** ticker tape: seconds since it went up (below 0: none) */
  tape: -1,
};

/** What the game wants of them now */
export type Mood = { tense: number; swell: number; chant: number; jeer: number };

const FADE = { joy: 3.4, woe: 2.6, flash: 0.7 };

export function clearStands(on: boolean) {
  Object.assign(stands, { on, tense: 0, swell: 0, chant: 0, jeer: 0, flash: 0, tape: -1, loud: 0 });
  stands.joy.us = stands.joy.them = stands.woe.us = stands.woe.them = 0;
}

/** Something's happened, and it's good for `side`: `how` (0 … 1) */
export function erupt(side: Fans, how: number) {
  const other = side === 'us' ? 'them' : 'us';
  stands.joy[side] = Math.max(stands.joy[side], how);
  stands.woe[side] = 0;
  stands.joy[other] = 0;
  stands.woe[other] = Math.max(stands.woe[other], how);
  stands.tense = stands.swell = 0;
  stands.flash = Math.max(stands.flash, how);
  stands.loud = how;
  // (three quarters of them are yours: their end's roar is your end's groan)
  if (side === 'us') stands.roars++;
  else stands.groans++;
}

export function stepStands(dt: number, want: Mood) {
  if (!stands.on || dt <= 0) return;
  const to = (now: number, there: number, per: number) => now + (there - now) * Math.min(1, dt * per);
  stands.tense = to(stands.tense, want.tense, want.tense > stands.tense ? 2.5 : 6);
  // (it climbs with the run, and it's gone the moment it's struck)
  stands.swell = to(stands.swell, want.swell, want.swell > stands.swell ? 9 : 5);
  stands.chant = to(stands.chant, want.chant, 1.4);
  stands.jeer = to(stands.jeer, want.jeer, 2.2);
  for (const side of ['us', 'them'] as const) {
    stands.joy[side] *= Math.exp(-dt / FADE.joy);
    stands.woe[side] *= Math.exp(-dt / FADE.woe);
  }
  stands.flash *= Math.exp(-dt / FADE.flash);
  if (stands.tape >= 0) stands.tape += dt;
}
