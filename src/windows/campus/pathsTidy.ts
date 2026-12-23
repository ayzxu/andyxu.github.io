/* pathsTidy — the map's roads and walks, put right before they're built.

   OpenStreetMap draws a road bridge as several ways: the roadway, a footway
   down each side, sometimes a bike lane, and the crossing at its end, each
   tagged a bridge. Built one by one, each got a deck at its own height with
   a parapet down both its sides: so a wall stood between the road and its
   own pavement, another across the road at the crossing, and a step where
   the deck met the street. Here they're made one bridge:

   - a deck's ends come down to the ground where the ground is there to
     meet (and two decks that meet in mid-air agree on a height);
   - a footway or bike lane beside a road's deck takes that deck's height,
     with a parapet on its outer side only, and the deck loses the parapet
     on that side;
   - a walk across a deck lies flat on it, with no parapet at all.

   And off the bridges, a pavement the map has running inside a roadway (the
   map's roads are drawn as wide as their widest) is moved out to its edge.

   Plain data in and out, no Three.js: world.ts runs the campus's paths
   through this once, and each chunk's as it arrives. */

export type TidyPath = {
  k: string;
  w: number;
  /** x, z pairs, in decimetres */
  p: number[];
  b?: number;
  y?: [number, number];
  /** which sides of a bridge get a parapet: 1 the side toward (−dz, dx) as it
      runs along (dx, dz), 2 the other; 3 (or missing) both */
  rail?: number;
  /** its deck meets the ground at the height of the road or walk that runs onto it (set here) */
  flush?: boolean;
  /** a way on the ground that runs onto a deck: the height it's held up to
      at its start and its end (the deck's there), so it ramps up to the deck
      where the ground falls away before it; null where it meets none */
  fill?: [number | null, number | null];
  /** a road's ends that are rounded off (dressRoads): not the ones cut at a chunk's edge */
  cap?: [boolean, boolean];
  /** where other roads join this one (dressRoads): pairs of how far along
      it (m) and how far each way the crossing reaches (m). No paint there. */
  joins?: number[];
  /** one carriageway of two (dressRoads), or one-way: no yellow line down its middle */
  one?: boolean;
  /** its width was measured with the deck: left as it is, however close another runs */
  exact?: boolean;
};

type V2 = [number, number];
const pointsOf = (flat: number[]): V2[] => {
  const out: V2[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i] / 10, flat[i + 1] / 10]);
  return out;
};

/** The nearest point of a polyline: how far off it is, which side (+1 toward
    (dz, −dx) as the line runs along (dx, dz), −1 the other), how far along (m, and as a share), the way the
    line runs there, and whether that's past one of its ends */
function nearest(pts: V2[], x: number, z: number) {
  let best = { d: Infinity, side: 0, along: 0, share: 0, tx: 1, tz: 0, past: false, px: x, pz: z };
  let run = 0;
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    const raw = ((x - ax) * dx + (z - az) * dz) / (len * len);
    const t = Math.max(0, Math.min(1, raw));
    const px = ax + dx * t;
    const pz = az + dz * t;
    const d = Math.hypot(px - x, pz - z);
    if (d < best.d) {
      const cross = (x - ax) * dz - (z - az) * dx;
      best = { d, side: Math.sign(cross) || 1, along: run + len * t, share: (run + len * t) / (total || 1), tx: dx / len, tz: dz / len, past: (i === 1 && raw < -0.02) || (i === pts.length - 1 && raw > 1.02), px, pz };
    }
    run += len;
  }
  return best;
}

/** A deck may sit this far above the ground at its end and still be brought
    down to it; higher, and it lands on something (a building's upper door,
    another deck) and is left where the map has it */
const LANDS = 2.6;

/** Make each crossing's ways one bridge (see above). `ground`: the height of
    the ground at a point. Returns new paths, in the same order; the ones
    that aren't bridges are passed through untouched. */
export function settleBridges<T extends TidyPath>(paths: T[], ground: (x: number, z: number) => number): T[] {
  const idx = paths.map((p, i) => (p.b && p.y ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return paths;
  const out = [...paths];
  const pts = new Map<number, V2[]>();
  for (const i of idx) {
    pts.set(i, pointsOf(paths[i].p));
    out[i] = { ...paths[i], y: [...paths[i].y!] as [number, number], rail: paths[i].rail ?? 3, flush: true };
  }
  const end = (i: number, k: 0 | 1): V2 => {
    const q = pts.get(i)!;
    return k ? q[q.length - 1] : q[0];
  };
  /** the deck's height a share of the way along it */
  const deck = (i: number, share: number) => out[i].y![0] + (out[i].y![1] - out[i].y![0]) * Math.max(0, Math.min(1, share));
  const wide = (i: number) => paths[i].k === 'road' || paths[i].w >= 5;

  // where the ways that aren't bridges begin and end: which way, which end
  const grounded: { x: number; z: number; path: number; end: 0 | 1 }[] = [];
  paths.forEach((p, path) => {
    if (p.b || p.p.length < 4) return;
    grounded.push({ x: p.p[0] / 10, z: p.p[1] / 10, path, end: 0 }, { x: p.p[p.p.length - 2] / 10, z: p.p[p.p.length - 1] / 10, path, end: 1 });
  });
  const joining = (x: number, z: number) => grounded.filter((g) => Math.abs(g.x - x) < 0.35 && Math.abs(g.z - z) < 0.35);
  /** The ground a little way back along a way from one of its ends: where
      the street is before the land starts to fall to what the bridge crosses */
  const back = (path: number, from: 0 | 1, far: number): number => {
    const q = pointsOf(paths[path].p);
    if (from) q.reverse();
    let left = far;
    for (let k = 1; k < q.length; k++) {
      const len = Math.hypot(q[k][0] - q[k - 1][0], q[k][1] - q[k - 1][1]);
      if (len >= left) return ground(q[k - 1][0] + ((q[k][0] - q[k - 1][0]) * left) / len, q[k - 1][1] + ((q[k][1] - q[k - 1][1]) * left) / len);
      left -= len;
    }
    return ground(...q[q.length - 1]);
  };

  // 1. each deck's ends: down to the ground, or agreed with the deck it meets
  const settle = (list: number[]) => {
    for (const i of list)
      for (const k of [0, 1] as const) {
        const [x, z] = end(i, k);
        const meets = list.filter((j) => j !== i && ([0, 1] as const).some((e) => Math.hypot(end(j, e)[0] - x, end(j, e)[1] - z) < 0.35));
        if (meets.length) {
          // (the lower index sets it, so both come to the same number whichever is asked first)
          const j = Math.min(i, ...meets);
          const e = ([0, 1] as const).find((e) => Math.hypot(end(j, e)[0] - x, end(j, e)[1] - z) < 0.35)!;
          if (j !== i) out[i].y![k] = out[j].y![e];
          continue;
        }
        const g = ground(x, z);
        // a street or walk on the ground starts from here: then this is
        // where the deck comes down to it, however high the map has it. Not
        // to the ground right at the abutment, though, which has often
        // begun to fall away: to the street's own height a few metres back.
        const joined = joining(x, z).filter((j) => paths[j.path].k === paths[i].k);
        if (joined.length) out[i].y![k] = Math.max(g, Math.min(g + 3, Math.max(...joined.map((j) => back(j.path, j.end, 9))) - 0.25));
        else if (joining(x, z).length || out[i].y![k] - g <= LANDS) out[i].y![k] = g;
      }
  };
  const mains = idx.filter(wide);
  settle(mains);

  // 2. the narrow ones: a main deck's footway, a crossing on it, or a footbridge of their own
  const alone: number[] = [];
  /** the footways beside a deck: which deck, which side of it, how far off */
  const beside: { i: number; host: number; side: number; d: number }[] = [];
  for (const i of idx) {
    if (wide(i)) continue;
    const q = pts.get(i)!;
    const mid = q[Math.floor(q.length / 2)];
    const [mx, mz] = q.length % 2 ? mid : [(q[q.length / 2 - 1][0] + mid[0]) / 2, (q[q.length / 2 - 1][1] + mid[1]) / 2];
    const [ax, az] = q[0];
    const [bx, bz] = q[q.length - 1];
    const len = Math.hypot(bx - ax, bz - az) || 1;
    let host = -1;
    let how = nearest(q, mx, mz);
    for (const m of mains) {
      const n = nearest(pts.get(m)!, mx, mz);
      if (n.past || n.d > paths[m].w / 2 + paths[i].w / 2 + 9 || (host >= 0 && n.d >= how.d)) continue;
      host = m;
      how = n;
    }
    if (host < 0) {
      alone.push(i);
      continue;
    }
    const along = Math.abs(((bx - ax) * how.tx + (bz - az) * how.tz) / len);
    const hostPts = pts.get(host)!;
    if (along > 0.8) {
      // beside it: the deck's own height all the way, a parapet on the far side only
      const reach = (m: number) => paths[m].w / 2 + paths[i].w / 2 + 9;
      for (const k of [0, 1] as const) {
        // (a long footway may run beside two decks end to end: each of its ends takes the one it's beside)
        let from = host;
        let n = nearest(hostPts, ...end(i, k));
        for (const m of mains) {
          const o = nearest(pts.get(m)!, ...end(i, k));
          if (!o.past && o.d <= reach(m) && (n.past || o.d < n.d)) {
            from = m;
            n = o;
          }
        }
        out[i].y![k] = deck(from, n.share);
      }
      // (which side of the footway the deck is on, as the footway runs)
      const hostSide = nearest(q, how.px, how.pz).side;
      out[i].rail = hostSide > 0 ? 1 : 2;
      beside.push({ i, host, side: how.side, d: how.d });
      // every deck it runs beside loses its parapet on that side
      for (const m of mains) {
        const mp = pts.get(m)!;
        for (let k = 0; k < q.length; k++) {
          const steps = k ? Math.max(1, Math.ceil(Math.hypot(q[k][0] - q[k - 1][0], q[k][1] - q[k - 1][1]) / 8)) : 1;
          for (let t = 1; t <= steps; t++) {
            const x = k ? q[k - 1][0] + ((q[k][0] - q[k - 1][0]) * t) / steps : q[0][0];
            const z = k ? q[k - 1][1] + ((q[k][1] - q[k - 1][1]) * t) / steps : q[0][1];
            const o = nearest(mp, x, z);
            if (!o.past && o.d <= reach(m)) out[m].rail = (out[m].rail ?? 3) & ~(o.side > 0 ? 2 : 1);
          }
        }
      }
    } else if (along < 0.55 && how.d < paths[host].w / 2 + 1.5) {
      // across it: flat on the deck, nothing to fence
      const h = deck(host, how.share);
      out[i].y = [h, h];
      out[i].rail = 0;
    } else alone.push(i);
  }
  // two beside the same deck on the same side (a bike lane, then a footway):
  // only the outermost is fenced
  for (const a of beside) if (beside.some((b) => b !== a && b.host === a.host && b.side === a.side && b.d > a.d)) out[a.i].rail = 0;
  // …and each is drawn hard against the deck (or against the one inside it):
  // the map's roads are only as wide as a guess, and a gap between a deck
  // and its own footway is a drop to the valley floor
  for (const a of beside) {
    const inner = beside.filter((b) => b.host === a.host && b.side === a.side && b.d < a.d).reduce((w, b) => w + paths[b.i].w, 0);
    const q = pts.get(a.i)!;
    const moved = q.map(([x, z]): V2 => {
      let best: ReturnType<typeof nearest> | null = null;
      let half = 0;
      for (const m of mains) {
        const n = nearest(pts.get(m)!, x, z);
        if (n.past || n.d > paths[m].w / 2 + paths[a.i].w / 2 + 9 || (best && n.d >= best.d)) continue;
        best = n;
        half = paths[m].w / 2;
      }
      if (!best || best.d < 0.5) return [x, z];
      const k = (half + inner + paths[a.i].w / 2) / best.d;
      return [best.px + (x - best.px) * k, best.pz + (z - best.pz) * k];
    });
    pts.set(a.i, moved);
    out[a.i] = { ...out[a.i], p: moved.flatMap(([x, z]) => [Math.round(x * 10), Math.round(z * 10)]) };
  }
  settle(alone);

  // 3. the ways on the ground that run onto a deck are held up to it
  for (const i of idx)
    for (const k of [0, 1] as const) {
      const [x, z] = end(i, k);
      const y = out[i].y![k];
      if (y - ground(x, z) < 0.05) continue;
      for (const j of joining(x, z)) {
        const fill: [number | null, number | null] = [...(out[j.path].fill ?? [null, null])] as [number | null, number | null];
        fill[j.end] = Math.max(fill[j.end] ?? -Infinity, y);
        out[j.path] = { ...out[j.path], fill };
      }
    }
  return out;
}

/** Move a pavement out of a roadway it runs along inside. Returns new
    paths; only walks that needed it are changed. */
export function clearRoadways<T extends TidyPath>(paths: T[]): T[] {
  const roads = paths.filter((p) => p.k === 'road' && !p.b).map((p) => ({ pts: pointsOf(p.p), half: p.w / 2 }));
  if (!roads.length) return paths;
  const boxes = roads.map((r) => {
    const xs = r.pts.map((p) => p[0]);
    const zs = r.pts.map((p) => p[1]);
    return [Math.min(...xs) - r.half - 3, Math.min(...zs) - r.half - 3, Math.max(...xs) + r.half + 3, Math.max(...zs) + r.half + 3];
  });
  return paths.map((p) => {
    if (p.k !== 'walk' || p.b) return p;
    const q = pointsOf(p.p);
    if (q.length < 2) return p;
    let moved = false;
    const next = q.map(([x, z], i): V2 => {
      // the way the walk runs here
      const [ax, az] = q[Math.max(0, i - 1)];
      const [bx, bz] = q[Math.min(q.length - 1, i + 1)];
      const len = Math.hypot(bx - ax, bz - az) || 1;
      for (let r = 0; r < roads.length; r++) {
        const [x0, z0, x1, z1] = boxes[r];
        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        const n = nearest(roads[r].pts, x, z);
        const want = roads[r].half + p.w / 2 + 0.15;
        // beside the road and inside its edge (not crossing it, not beyond its end)
        if (n.past || n.d >= want - 0.05 || n.d < 0.6) continue;
        if (Math.abs(((bx - ax) * n.tx + (bz - az) * n.tz) / len) < 0.8) continue;
        moved = true;
        const k = want / n.d;
        return [n.px + (x - n.px) * k, n.pz + (z - n.pz) * k];
      }
      return [x, z];
    });
    return moved ? { ...p, p: next.flatMap(([x, z]) => [Math.round(x * 10), Math.round(z * 10)]) } : p;
  });
}

/** Dress the roads for drawing. The map gives a road as a line and a width;
    drawn as that alone it ends square, its centre line runs on through every
    crossing, and a motorway's two carriageways (each a line of its own, each
    as wide as the widest guess) lie half over each other as one slab of
    asphalt with two yellow lines. Here:

    - an end is marked to be rounded off, unless it's where a chunk cut the
      road (`edge` says: its other half carries on from there);
    - every place another road joins is noted, with how far the crossing
      reaches, so the paint can stop short of it;
    - a road with another running close beside it the same way is one
      carriageway of two: narrowed until the two clear each other, and
      marked one-way.

    Returns new paths, in the same order; walks and bridges' own heights are
    untouched. */
export function dressRoads<T extends TidyPath>(paths: T[], edge?: (x: number, z: number) => boolean): T[] {
  const roads = paths.map((p, i) => (p.k === 'road' && p.p.length >= 4 ? i : -1)).filter((i) => i >= 0);
  if (!roads.length) return paths;
  const out = [...paths];
  const pts = new Map<number, V2[]>();
  for (const i of roads) pts.set(i, pointsOf(paths[i].p));

  // 1. twin carriageways
  const boxes = new Map<number, [number, number, number, number]>();
  for (const i of roads) {
    const q = pts.get(i)!;
    const xs = q.map((v) => v[0]);
    const zs = q.map((v) => v[1]);
    boxes.set(i, [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)]);
  }
  const width = new Map<number, number>();
  for (const i of roads) {
    const q = pts.get(i)!;
    const [x0, z0, x1, z1] = boxes.get(i)!;
    let long = 0;
    let beside = 0;
    let gap = Infinity;
    for (let k = 1; k < q.length; k++) {
      const len = Math.hypot(q[k][0] - q[k - 1][0], q[k][1] - q[k - 1][1]);
      if (len < 1e-6) continue;
      const [ux, uz] = [(q[k][0] - q[k - 1][0]) / len, (q[k][1] - q[k - 1][1]) / len];
      const steps = Math.max(1, Math.round(len / 12));
      for (let t = 0; t < steps; t++) {
        const [x, z] = [q[k - 1][0] + ux * len * ((t + 0.5) / steps), q[k - 1][1] + uz * len * ((t + 0.5) / steps)];
        long += len / steps;
        let d = Infinity;
        for (const j of roads) {
          if (j === i || !!paths[j].b !== !!paths[i].b) continue;
          const reach = (paths[i].w + paths[j].w) / 2;
          const [a0, b0, a1, b1] = boxes.get(j)!;
          if (a0 > x1 + reach || a1 < x0 - reach || b0 > z1 + reach || b1 < z0 - reach) continue;
          const n = nearest(pts.get(j)!, x, z);
          // (beside it across a median too: a wide road with another wide one a few metres off is half of one road)
          const median = paths[i].w >= 10 && paths[j].w >= 10 ? 16 : 0;
          if (n.past || n.d < 2 || n.d >= reach + median || Math.abs(ux * n.tx + uz * n.tz) < 0.94) continue;
          d = Math.min(d, n.d);
        }
        if (d < Infinity) {
          beside += len / steps;
          gap = Math.min(gap, d);
        }
      }
    }
    if (beside > 25 && beside > long * 0.5 && !paths[i].exact) width.set(i, Math.max(4.5, Math.min(paths[i].w, gap - 0.8)));
  }
  // (a lane beside a street is narrowed clear of it, but it's the wide ones that are carriageways)
  for (const [i, w] of width) out[i] = { ...out[i], w, ...(paths[i].w >= 10 ? { one: true } : {}) };

  // 2. where roads meet: the points two of them share
  const at = new Map<string, number[]>();
  /** how many ways lead off from a point: one for a road that ends there, two for one that runs through */
  const legs = new Map<string, number>();
  for (const i of roads) {
    const f = paths[i].p;
    const seen = new Set<string>();
    for (let k = 0; k + 1 < f.length; k += 2) {
      const key = `${f[k]},${f[k + 1]}`;
      legs.set(key, (legs.get(key) ?? 0) + (k === 0 || k === f.length - 2 ? 1 : 2));
      if (seen.has(key)) continue;
      seen.add(key);
      const list = at.get(key);
      if (list) list.push(i);
      else at.set(key, [i]);
    }
  }
  for (const i of roads) {
    const f = paths[i].p;
    const q = pts.get(i)!;
    const joins: number[] = [];
    let run = 0;
    for (let k = 0; k < q.length; k++) {
      if (k) run += Math.hypot(q[k][0] - q[k - 1][0], q[k][1] - q[k - 1][1]);
      const key = `${f[k * 2]},${f[k * 2 + 1]}`;
      const others = at.get(key)!.filter((j) => j !== i);
      // (two roads end to end are one road carrying on, not a crossing)
      if (others.length && legs.get(key)! >= 3) joins.push(run, Math.max(...others.map((j) => out[j].w / 2)) + 0.8);
    }
    const end = (k: 0 | 1) => {
      const [x, z] = k ? q[q.length - 1] : q[0];
      // (nor where it carries on as another road: that one's paint runs up to the join)
      return !edge?.(x, z) && legs.get(k ? `${f[f.length - 2]},${f[f.length - 1]}` : `${f[0]},${f[1]}`) !== 2;
    };
    out[i] = { ...out[i], cap: [end(0), end(1)], ...(joins.length ? { joins } : {}) };
  }
  return out;
}
