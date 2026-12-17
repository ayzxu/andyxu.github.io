/* sfx — what happens in the world that makes a noise, queued where it
   happens and heard by Sound.tsx, which synthesises everything with Web
   Audio (no recordings to download). Kept free of audio code so the world's
   rules run anywhere, the tests included. */

export type SfxKind =
  /** a trunk snapping, and the tree hitting the ground */
  | 'treeHit'
  | 'treeLand'
  /** a lamp post knocked over, and its lantern shattering */
  | 'lampHit'
  | 'lampLand'
  /** a panel of the Fence splintering */
  | 'fenceHit'
  /** a snowball thrown, and where it lands */
  | 'throw'
  | 'snowHit'
  /** someone knocked down, or just jostled */
  | 'knock'
  | 'bump'
  /** the ride into a wall, a car, a parked thing */
  | 'crash'
  | 'carHit'
  /** the ride's hop, a mini-turbo charging up a tier, its boost, a landing */
  | 'hop'
  | 'turbo'
  | 'boost'
  | 'rideLand'
  /** on foot: a footstep (power: speed, m/s), a jump and a landing */
  | 'step'
  | 'jump'
  | 'land'
  /** a car held up by someone in the road (power 2: the bus) */
  | 'horn'
  /** a car's door yanked open (or shut) as you take it or get out */
  | 'door'
  /** a ball: bouncing (power: how hard), kicked, off a rim or a post, a
      tennis racket's pop, and a basket's swish */
  | 'bounce'
  | 'kick'
  | 'rim'
  | 'racket'
  | 'swish'
  /** a field goal off an upright or the crossbar */
  | 'doink'
  /** the jetpack's wings snapping open */
  | 'wings'
  /** a pickup game: the horn at the end, and the people watching cheering
      (power: how loud) */
  | 'buzzer'
  | 'cheer'
  /** the ref's whistle: a ball out of bounds */
  | 'whistle'
  /** Kit's guide: a move done, a bright little two-note ding */
  | 'chime'
  /** the lawn games: a hand on a volleyball (power: 0.3 a soft set or
      bump … 1.5 a spike), a ball landing on the grass, a spikeball off the
      net's springy middle, off its hard rim, and the hand slapping it down */
  | 'volley'
  | 'turf'
  | 'netPop'
  | 'rimClack'
  | 'slap'
  /** a frisbee or a ball caught: a soft clap of the hands */
  | 'catch';

export type SfxEvent = { kind: SfxKind; x: number; y: number; z: number; power: number };

/** Waiting to be heard; Sound.tsx empties it every frame (and it's capped,
    so nothing piles up while the sound is off) */
export const sfxQueue: SfxEvent[] = [];

export function sfx(kind: SfxKind, x: number, y: number, z: number, power = 1) {
  if (sfxQueue.length < 48) sfxQueue.push({ kind, x, y, z, power });
}
