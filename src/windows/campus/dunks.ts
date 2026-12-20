/* dunks — the ways a dunk can go down in the 2-on-2, and the packages
   they come in. A dunker carries one package (you pick yours; the others
   are dealt one each game), and each dunk is drawn from it to suit where
   it's taken from: the long ones need a run at it from out past the
   dotted line, a reverse comes naturally along the baseline, and red hot
   they go for the showy ones.

   Each style says how the body turns in the air (whole turns about the
   vertical, somersaults), how high over the line to the rim it arcs, how
   likely the dunker is to hang on the rim after, and how the arms go:
   armsAt gives both arms' angles at any point of the take-off, for you
   (runner.ts) and for them (fieldPlay.ts), and where the ball is held, so
   the ball stays in the hand that has it. Plain numbers, no THREE. */

export type DunkId = 'power' | 'tomahawk' | 'reverse' | 'cradle' | 'windmill' | 'spin360' | 'betweenLegs' | 'flip';
export type PackageId = 'all' | 'power' | 'flyer' | 'finesse';

export type DunkStyle = {
  id: DunkId;
  name: string;
  /** what's shouted when it goes down */
  calls: string[];
  /** turns about the vertical on the way up (½: you finish with your back to the rim) */
  spin: number;
  /** head over heels */
  flip: number;
  /** only off a long take-off (from past the dunk line, on turbo) */
  far: boolean;
  /** the chance they hang on the rim after */
  hang: number;
  /** extra height over the line to the rim, metres */
  lift: number;
};

export const DUNKS: Record<DunkId, DunkStyle> = {
  power: { id: 'power', name: 'Two-hand power slam', calls: ['POWER SLAM!', 'THROWN DOWN!', 'HAMMERED HOME!'], spin: 0, flip: 0, far: false, hang: 0.6, lift: 0 },
  tomahawk: { id: 'tomahawk', name: 'Tomahawk', calls: ['TOMAHAWK!', 'CHOPPED DOWN!'], spin: 0, flip: 0, far: false, hang: 0.45, lift: 0.15 },
  reverse: { id: 'reverse', name: 'Reverse jam', calls: ['REVERSE JAM!', 'BACKWARDS!'], spin: 0.5, flip: 0, far: false, hang: 0.25, lift: 0.1 },
  cradle: { id: 'cradle', name: 'Rock the cradle', calls: ['ROCK THE CRADLE!', 'CRADLED AND JAMMED!'], spin: 0, flip: 0, far: true, hang: 0.5, lift: 0.2 },
  windmill: { id: 'windmill', name: 'Windmill', calls: ['WINDMILL!', 'AROUND THE WORLD!'], spin: 0, flip: 0, far: true, hang: 0.35, lift: 0.3 },
  spin360: { id: 'spin360', name: '360', calls: ['THREE-SIXTY!', 'SPUN AND SLAMMED!'], spin: 1, flip: 0, far: true, hang: 0.15, lift: 0.3 },
  betweenLegs: { id: 'betweenLegs', name: 'Between the legs', calls: ['BETWEEN THE LEGS!', 'THROUGH THE LEGS!'], spin: 0, flip: 0, far: true, hang: 0.1, lift: 0.45 },
  flip: { id: 'flip', name: 'Front flip', calls: ['FRONT FLIP JAM!', 'HEAD OVER HEELS!'], spin: 0, flip: 1, far: true, hang: 0, lift: 0.5 },
};

export type DunkPackage = { id: PackageId; name: string; styles: DunkId[] };

export const PACKAGES: DunkPackage[] = [
  // any of them, whichever suits where you took off from: what you start with
  { id: 'all', name: 'Mixed', styles: ['power', 'tomahawk', 'reverse', 'cradle', 'windmill', 'spin360', 'betweenLegs', 'flip'] },
  { id: 'power', name: 'Power', styles: ['power', 'tomahawk', 'reverse', 'cradle'] },
  { id: 'flyer', name: 'High flyer', styles: ['windmill', 'spin360', 'betweenLegs', 'flip', 'tomahawk'] },
  { id: 'finesse', name: 'Finesse', styles: ['reverse', 'cradle', 'spin360', 'tomahawk', 'power'] },
];

export const packageOf = (id: PackageId): DunkPackage => PACKAGES.find((p) => p.id === id) ?? PACKAGES[0];
export const nextPackage = (id: PackageId): PackageId => PACKAGES[(PACKAGES.findIndex((p) => p.id === id) + 1) % PACKAGES.length].id;

/**
 * A dunk from a package: one that can be done from here (a long take-off
 * or not), a reverse likelier along the baseline, the showy ones likelier
 * red hot, and not the same one twice running if there's another.
 * `crowd` (NPCs) can't somersault.
 */
export function pickDunk(pkg: PackageId, o: { far: boolean; baseline: boolean; hot: boolean; last?: DunkId | null; npc?: boolean }, rnd: () => number = Math.random): DunkId {
  const styles = packageOf(pkg).styles.filter((s) => (o.far || !DUNKS[s].far) && !(o.npc && DUNKS[s].flip));
  if (!styles.length) return 'power';
  const weights = styles.map((s) => {
    let w = 1;
    if (s === 'reverse' && o.baseline) w *= 4;
    if (s === 'reverse' && !o.baseline) w *= 0.4;
    if (o.hot && DUNKS[s].far) w *= 2.5;
    if (o.far && DUNKS[s].far) w *= 1.6;
    if (s === o.last && styles.length > 1) w *= 0.15;
    return w;
  });
  let r = rnd() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < styles.length; i++) {
    r -= weights[i];
    if (r <= 0) return styles[i];
  }
  return styles[styles.length - 1];
}

/* --- The arms ------------------------------------------------------------------------------ */

/** One arm from the shoulder: rx about the shoulder's side-to-side axis
    (0 hanging, −π/2 straight ahead, −π straight up, past that back over
    the head), rz out to the side, and the elbow's bend (negative) */
export type Arm = { rx: number; rz: number; bend: number };
/** Both arms (left then right), where the ball is, and the legs' tuck
    (0 as they are, 1 knees right up) */
export type DunkArms = { arms: [Arm, Arm]; ball: 'both' | 'left' | 'right'; tuck: number; legsApart: number };

const clamp01 = (k: number) => Math.max(0, Math.min(1, k));
const smooth = (a: number, b: number, t: number) => {
  const k = clamp01((t - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const arm = (rx: number, rz: number, bend: number): Arm => ({ rx, rz, bend });

/** The hammer: from wherever the arms were to down by the rim, fast */
const SLAM = 0.86;
const DOWN = 0.95;

/**
 * Both arms for a dunk `k` of the way through the take-off (0 off the
 * floor, 1 down), and where the ball is. Rz is outward-positive for both
 * arms (the caller mirrors the right).
 */
export function armsAt(id: DunkId, k: number): DunkArms {
  const s = smooth(SLAM, DOWN, k);
  const down = arm(-1.15, 0.2, -0.35);
  const finish = (a: Arm): Arm => arm(mix(a.rx, down.rx, s), mix(a.rz, down.rz, s), mix(a.bend, down.bend, s));
  switch (id) {
    case 'power': {
      // gathered at the chest, then both up and cocked back behind the head
      const up = smooth(0.1, 0.55, k);
      const a = finish(arm(mix(-1.0, -3.25, up), mix(-0.3, 0.2, up), mix(-1.5, -1.1, up)));
      return { arms: [a, a], ball: 'both', tuck: 0.35 * up, legsApart: 0 };
    }
    case 'tomahawk': {
      // the ball cocked far back behind the head in the right hand, the left
      // up in front for balance, then chopped down
      const up = smooth(0.1, 0.6, k);
      // (cocked as far back as the chop down can come through in a few frames)
      const r = finish(arm(mix(-1.0, -3.3, up), mix(-0.2, 0.15, up), mix(-1.4, -1.9, up)));
      const l = finish(arm(mix(-1.0, -2.3, up), 0.35, -0.3));
      return { arms: [l, r], ball: up > 0.2 ? 'right' : 'both', tuck: 0.6 * up, legsApart: 0.3 * up };
    }
    case 'reverse': {
      // up and back over the head, slammed down behind (back to the rim)
      const up = smooth(0.15, 0.6, k);
      const a = arm(mix(-1.0, -3.0, up), 0.15, mix(-1.4, -0.4, up));
      const back = smooth(0.82, 0.93, k);
      const b = arm(mix(a.rx, -3.75, back), a.rz, mix(a.bend, -0.2, back));
      return { arms: [b, b], ball: 'both', tuck: 0.25, legsApart: 0 };
    }
    case 'cradle': {
      // the ball swept down and cradled in the right forearm by the hip,
      // then swung right round and over the top, hammered down
      const curl = smooth(0.1, 0.35, k);
      const swing = smooth(0.4, 0.84, k);
      const rx = swing > 0 ? mix(0.55, -3.4, swing) : mix(-1.0, 0.55, curl);
      const r = finish(arm(rx, mix(0.15, 0.1, swing), mix(mix(-1.3, -1.9, curl), -0.5, swing)));
      const l = finish(arm(-1.5, 0.6, -0.4));
      return { arms: [l, r], ball: curl > 0.4 || swing > 0 ? 'right' : 'both', tuck: 0.5, legsApart: 0.2 };
    }
    case 'windmill': {
      // the right arm all the way round: down past the hip, back, up and over
      const go = smooth(0.15, 0.86, k);
      // forward and down (−0.6) through back (+1.6) and up behind the head (+π)…
      // and over (2π − 1.15, the slam spot)
      const rx = mix(-0.6, Math.PI * 2 - 1.15, go);
      const r = arm(rx, 0.12, -0.15);
      const l = finish(arm(-2.0, 0.55, -0.3));
      return { arms: [l, r], ball: k > 0.12 ? 'right' : 'both', tuck: 0.4, legsApart: 0.25 };
    }
    case 'spin360': {
      // the ball tucked into the chest through the spin, then up and down
      const up = smooth(0.62, 0.8, k);
      const a = finish(arm(mix(-0.85, -3.1, up), mix(-0.45, 0.15, up), mix(-1.9, -0.6, up)));
      return { arms: [a, a], ball: 'both', tuck: 0.7 * (1 - up), legsApart: 0 };
    }
    case 'betweenLegs': {
      // knees up, the ball passed under them right to left, then the left
      // hand takes it up and over
      const under = smooth(0.15, 0.5, k);
      const up = smooth(0.52, 0.84, k);
      const r = finish(arm(mix(mix(-1.0, -0.2, under), -1.4, up), 0.1, -0.3));
      const l = finish(arm(mix(mix(-1.0, -0.3, under), -3.3, up), 0.12, mix(-0.4, -0.5, up)));
      const tuck = 1 - 0.6 * up;
      return { arms: [l, r], ball: under < 0.55 ? 'right' : 'left', tuck, legsApart: 0.55 * (1 - up) };
    }
    case 'flip': {
      // tucked through the somersault, out of it and down
      const out = smooth(0.7, 0.84, k);
      const a = finish(arm(mix(-1.2, -3.1, out), 0.2, mix(-1.8, -0.4, out)));
      return { arms: [a, a], ball: 'both', tuck: 1 - out, legsApart: 0 };
    }
  }
}

/** Arms straight up, hands on the rim */
export const HANG_ARMS: [Arm, Arm] = [arm(-3.08, 0.16, -0.05), arm(-3.08, 0.16, -0.05)];
