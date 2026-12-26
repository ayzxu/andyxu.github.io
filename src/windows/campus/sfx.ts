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
  /** a punch or a kick (brawl.ts): thrown (power: how hard), landing on
      someone, and the kick that sends them off */
  | 'swing'
  | 'punch'
  | 'smash'
  /** someone knocked down, or just jostled */
  | 'knock'
  | 'bump'
  /** you (on foot or on the ride) running into someone: a wet squish
      (power: how fast, m/s ÷ 10), and them yelling about it (`word` says
      what, `voice` how high their voice is, Hz) */
  | 'squish'
  | 'yell'
  /** the ride into a wall, a car, a parked thing */
  | 'crash'
  | 'carHit'
  /** a car: its engine catching fire, burning, and going up */
  | 'ignite'
  | 'burn'
  | 'explode'
  /** the ride's hop, a mini-turbo charging up a tier, its boost, a landing */
  | 'hop'
  | 'turbo'
  | 'boost'
  | 'rideLand'
  /** a sports car: its turbo spooling up (power: the seconds it takes) and
      blowing off, a gear going in, the exhaust popping as you lift */
  | 'spool'
  | 'blowoff'
  | 'gear'
  | 'backfire'
  /** the skateboard: the tail popped off the ground, a foot flicking the
      board round, its wheels coming down on concrete, its trucks onto an
      edge (power: 1 steel, less stone), and a line of tricks scored
      (power: how many are in it) */
  | 'pop'
  | 'flick'
  | 'clack'
  | 'clank'
  | 'score'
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
  /** a basketball on a court: the deep, ringing bounce of a dribble (power:
      how hard), and off the backboard */
  | 'hoopsBounce'
  | 'board'
  /** a pass caught (a frisbee or a ball on the lawns too), a ball slapped away in a steal */
  | 'catch'
  | 'steal'
  /** a tennis ball's bounce: a quick, high pock (power: how hard) */
  | 'tennisBounce'
  /** a tennis ball into the net */
  | 'net'
  /** the line judge's call on a ball out, long or a fault */
  | 'lineCall'
  /** a point over in tennis: power 1 if it's yours, 0 if not */
  | 'point'
  /** sneakers on a court, squeaking on a hard cut or stop */
  | 'squeak'
  /** San Francisco's: a pickleball off a paddle, a cable car's bell, a sea
      lion, and the Golden Gate's foghorns (power 1: the high one, 2: the low) */
  | 'pickle'
  | 'bell'
  | 'sealion'
  | 'foghorn'
  /** something gone into the water (power: how big a splash), a swimmer's
      stroke or a paddle's, and coming up for air */
  | 'splash'
  | 'stroke'
  | 'gasp'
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
  /** Tartan Topple on the track: the starter's gun, a foot slapping the
      track, a knee or an elbow knocking it, the body hitting it (power:
      how hard), a fall's crumple and yelp, the stands groaning, and the
      fanfare over the line */
  | 'topGun'
  | 'topSlap'
  | 'topKnock'
  | 'topThud'
  | 'topFall'
  | 'topGroan'
  | 'topFinish'
  /** the lawn games: a hand on a volleyball (power: 0.3 a soft set or
      bump … 1.5 a spike), a ball landing on the grass, a spikeball off the
      net's springy middle, off its hard rim, and the hand slapping it down */
  | 'volley'
  | 'turf'
  | 'netPop'
  | 'rimClack'
  | 'slap';

/** What someone run into yells: a startled "hey!", "whoa!", a hurt "ow!",
    and the long "aaah!" of someone sent flying */
export const YELLS = ['hey', 'whoa', 'ow', 'aah'] as const;
export type YellWord = (typeof YELLS)[number];

export type SfxEvent = { kind: SfxKind; x: number; y: number; z: number; power: number; word?: YellWord; voice?: number; /** made in a hall you're in (the dunk contest): what's outside isn't heard there */ inside?: boolean };

/** Waiting to be heard; Sound.tsx empties it every frame (and it's capped,
    so nothing piles up while the sound is off) */
export const sfxQueue: SfxEvent[] = [];

export function sfx(kind: SfxKind, x: number, y: number, z: number, power = 1, more?: { word?: YellWord; voice?: number }) {
  if (sfxQueue.length < 48) sfxQueue.push(more ? { kind, x, y, z, power, ...more } : { kind, x, y, z, power });
}
/** …in the hall you're in */
export function sfxInside(kind: SfxKind, x: number, y: number, z: number, power = 1) {
  if (sfxQueue.length < 48) sfxQueue.push({ kind, x, y, z, power, inside: true });
}
/** what your own feet do goes with you, wherever you are */
export const YOUR_FEET = new Set<SfxKind>(['step', 'squeak']);

/** Sneakers on a court: how hard a squeak moving at (lagX, lagZ) a moment
    ago and (vx, vz) now makes, 0 for none. Only a real cut or a stop from a
    run squeaks: easing off, or turning gently, doesn't. */
export function squeakFor(lagX: number, lagZ: number, vx: number, vz: number): number {
  const was = Math.hypot(lagX, lagZ);
  if (was < 3.2) return 0;
  const change = Math.hypot(vx - lagX, vz - lagZ);
  if (change < 3.2) return 0;
  // how much of the old way you're still going: under half, it's a cut
  if ((vx * lagX + vz * lagZ) / (was * was) > 0.5) return 0;
  return Math.min(1.3, Math.max(0.4, change / 6));
}
