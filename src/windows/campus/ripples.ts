/* ripples — water that answers what's in it. A square of the surface round
   you, a grid of heights that push and pull on their neighbours, so whatever
   moves through it (a hull, a swimmer, a paddle, a splash) sends waves out
   that spread, cross, come back off the banks and die away; and with it the
   foam that's been whipped up, which spreads and thins.

   What floats pushes the water out of its way: each step a body says how deep
   it sits in each cell, and the water rises round it by however much more that
   is than the step before (after Müller, "Fast Water Simulation for Games").
   No more is made or lost than goes in, so a wake looks like one.

   The grid follows you a whole cell at a time. baySea.ts draws it (`data`),
   and water.ts adds it to how high the water is, for what floats. */

/** How fast a ripple travels (m/s), and how long one lasts (s) */
const SPEED = 2.7;
const LASTS = 5.5;
/** and foam */
const FOAM_LASTS = 6.5;
/** how fast it spreads (a share of the difference, a step) */
const SOAK = 0.013;
/** the longest step it's worked out by (s) */
const TICK = 1 / 60;
/** the rim of the grid, where what's leaving it dies away (cells) */
const RIM = 14;
/** the steepest a cell can stand over the next, and the highest anything gets (m) */
const MOST = 1.1;

/** Something in the water: a hull's outline, as deep as it sits */
export type Floating = {
  x: number;
  z: number;
  /** the way it points, as a unit vector */
  ux: number;
  uz: number;
  /** half its length and half its width (m), and how deep its middle is (m) */
  long: number;
  wide: number;
  deep: number;
};

export class Ripples {
  readonly n: number;
  readonly cell: number;
  /** the corner of the grid (its first cell's middle), in the campus's frame */
  x0 = 0;
  z0 = 0;
  /** height, foam, and the slope across and along, a cell at a time: for the shader */
  readonly data: Float32Array<ArrayBuffer>;
  /** where it's water: 255 there, 0 on land */
  readonly wet: Uint8Array<ArrayBuffer>;
  private h: Float32Array;
  private readonly v: Float32Array;
  private readonly foam: Float32Array;
  /** how much of each cell something's taking up (m), this step and the last */
  private sunk: Float32Array;
  private was: Float32Array;
  /** the rows with anything going on in them, as they'll be next, and the ones that are in the picture */
  private readonly busy: Uint8Array;
  private readonly next: Uint8Array;
  private readonly drawn: Uint8Array;
  private readonly touched: number[] = [];
  private readonly touchedWas: number[] = [];
  private placed = false;
  private owed = 0;
  /** nothing's moved for a while: nothing to do */
  private still = 0;
  private sweep = 0;
  /** bumped when the shader's picture of it changes, and when the land does */
  version = 0;
  shores = 0;

  constructor(n: number, cell: number) {
    this.n = n;
    this.cell = cell;
    const m = n * n;
    this.data = new Float32Array(m * 4);
    this.wet = new Uint8Array(m);
    [this.busy, this.next, this.drawn] = [0, 1, 2].map(() => new Uint8Array(n));
    [this.h, this.v, this.foam, this.sunk, this.was] = [0, 1, 2, 3, 4].map(() => new Float32Array(m));
  }

  /** The grid moved to be round a place, its water kept where it is; `isWater` says where there's any */
  follow(x: number, z: number, isWater: (x: number, z: number) => boolean) {
    const { n, cell } = this;
    const [i, j] = [Math.round(x / cell - n / 2), Math.round(z / cell - n / 2)];
    const [di, dj] = [i - Math.round(this.x0 / cell), j - Math.round(this.z0 / cell)];
    const first = !this.placed;
    [this.x0, this.z0] = [i * cell, j * cell];
    if (first || Math.abs(di) >= n || Math.abs(dj) >= n) {
      this.placed = true;
      for (const a of [this.h, this.v, this.foam, this.sunk, this.was]) a.fill(0);
      this.touched.length = this.touchedWas.length = 0;
      this.busy.fill(0);
      this.drawn.fill(1);
      this.look(0, n, 0, n, isWater);
      return;
    }
    if (di || dj) {
      for (const a of [this.h, this.v, this.foam, this.sunk, this.was, this.wet]) this.shift(a, di, dj);
      const moved = (list: number[]) => {
        let k = 0;
        for (const o of list) {
          const [c, r] = [(o % n) - di, ((o / n) | 0) - dj];
          if (c >= 0 && c < n && r >= 0 && r < n) list[k++] = r * n + c;
        }
        list.length = k;
      };
      moved(this.touched);
      moved(this.touchedWas);
      if (di > 0) this.look(n - di, n, 0, n, isWater);
      if (di < 0) this.look(0, -di, 0, n, isWater);
      if (dj > 0) this.look(0, n, n - dj, n, isWater);
      if (dj < 0) this.look(0, n, 0, -dj, isWater);
      // (everything's somewhere else in the picture now)
      if (dj) this.busy.fill(1);
      this.drawn.fill(1);
      this.version++;
    }
    // (and a few rows over again each time, for ground that's come in since)
    const rows = Math.max(1, n >> 6);
    this.look(0, n, this.sweep, Math.min(n, this.sweep + rows), isWater);
    this.sweep = (this.sweep + rows) % n;
  }

  private look(c0: number, c1: number, r0: number, r1: number, isWater: (x: number, z: number) => boolean) {
    const { n, cell, wet } = this;
    let changed = false;
    for (let r = r0; r < r1; r++)
      for (let c = c0; c < c1; c++) {
        const w = isWater(this.x0 + c * cell, this.z0 + r * cell) ? 255 : 0;
        const o = r * n + c;
        if (wet[o] === w) continue;
        wet[o] = w;
        changed = true;
        if (!w) this.h[o] = this.v[o] = this.foam[o] = 0;
      }
    if (changed) this.shores++;
  }

  private shift(a: Float32Array | Uint8Array, di: number, dj: number) {
    const { n } = this;
    const rows = dj >= 0 ? [0, n, 1] : [n - 1, -1, -1];
    for (let r = rows[0]; r !== rows[1]; r += rows[2]) {
      const from = r + dj;
      const o = r * n;
      if (from < 0 || from >= n) {
        a.fill(0, o, o + n);
        continue;
      }
      if (di >= 0) {
        a.copyWithin(o, from * n + di, from * n + n);
        a.fill(0, o + n - di, o + n);
      } else {
        a.copyWithin(o - di, from * n, from * n + n + di);
        a.fill(0, o, o - di);
      }
    }
  }

  private spot(x: number, z: number): number {
    const c = Math.round((x - this.x0) / this.cell);
    const r = Math.round((z - this.z0) / this.cell);
    return c < 1 || r < 1 || c >= this.n - 1 || r >= this.n - 1 ? -1 : r * this.n + c;
  }

  /** Whether any of a round patch is on the grid */
  near(x: number, z: number, r: number) {
    const [w, m] = [this.n * this.cell, r + 1];
    return x > this.x0 - m && z > this.z0 - m && x < this.x0 + w + m && z < this.z0 + w + m;
  }

  /** The water pushed: down (or up, less than none) by so much (m) in the middle of a round patch, and foam whipped up there (0 … 1) */
  poke(x: number, z: number, r: number, down: number, foam = 0) {
    if (!this.near(x, z, r)) return;
    const { n, cell } = this;
    const reach = Math.max(r, cell * 1.2);
    const [cx, cz] = [(x - this.x0) / cell, (z - this.z0) / cell];
    const k = Math.ceil((reach * 1.6) / cell);
    for (let j = Math.max(1, Math.floor(cz - k)); j <= Math.min(n - 2, Math.ceil(cz + k)); j++)
      for (let i = Math.max(1, Math.floor(cx - k)); i <= Math.min(n - 2, Math.ceil(cx + k)); i++) {
        const o = j * n + i;
        if (!this.wet[o]) continue;
        const d = (Math.hypot(i - cx, j - cz) * cell) / reach;
        if (d > 1.6) continue;
        // (a dent with a rim round it: as much water beside it as came out)
        const g = Math.exp(-d * d * 2.2);
        this.h[o] = Math.max(-MOST, Math.min(MOST, this.h[o] - down * g * (1 - 2.2 * d * d)));
        if (foam) this.foam[o] = Math.min(1, this.foam[o] + foam * g);
        this.stir(o);
      }
    this.still = 0;
  }

  /** Foam laid down, thinning away from the middle */
  froth(x: number, z: number, r: number, much: number) {
    const o = this.spot(x, z);
    if (o < 0) return;
    const { n, cell } = this;
    const k = Math.max(0, Math.ceil(r / cell));
    const [c, q] = [o % n, (o / n) | 0];
    for (let j = Math.max(1, q - k); j <= Math.min(n - 2, q + k); j++)
      for (let i = Math.max(1, c - k); i <= Math.min(n - 2, c + k); i++) {
        const p = j * n + i;
        if (!this.wet[p]) continue;
        const d = Math.hypot(this.x0 + i * cell - x, this.z0 + j * cell - z) / Math.max(r, cell);
        if (d < 1.2) this.foam[p] = Math.min(1, this.foam[p] + much * Math.max(0, 1 - d * d * 0.7));
        this.stir(p);
      }
    this.still = 0;
  }

  /** Something floating, for this step: the water goes round it */
  float(b: Floating) {
    const { n, cell } = this;
    const reach = Math.max(b.long, b.wide);
    if (b.deep <= 0 || !this.near(b.x, b.z, reach)) return;
    const [cx, cz] = [(b.x - this.x0) / cell, (b.z - this.z0) / cell];
    const k = Math.ceil(reach / cell) + 1;
    // (never thinner than the grid can hold)
    const wide = Math.max(b.wide, cell * 0.95);
    for (let j = Math.max(1, Math.floor(cz - k)); j <= Math.min(n - 2, Math.ceil(cz + k)); j++)
      for (let i = Math.max(1, Math.floor(cx - k)); i <= Math.min(n - 2, Math.ceil(cx + k)); i++) {
        const [dx, dz] = [(i - cx) * cell, (j - cz) * cell];
        const [a, s] = [(dx * b.ux + dz * b.uz) / b.long, (dx * -b.uz + dz * b.ux) / wide];
        const q = 1 - a * a - s * s;
        if (q <= 0) continue;
        const o = j * n + i;
        if (!this.wet[o]) continue;
        if (!this.sunk[o]) this.touched.push(o);
        this.sunk[o] = Math.max(this.sunk[o], b.deep * Math.min(1, q * 1.6) * (b.wide < cell ? b.wide / cell : 1));
      }
    this.still = 0;
  }

  /** The water let run, `dt` on */
  step(dt: number) {
    // round what's in it: up where it's just come, and down where it's just left
    const { n, h, sunk, was } = this;
    const lift = (o: number) => {
      const d = sunk[o] - was[o];
      if (Math.abs(d) < 1e-5) return;
      // (what a cell loses its neighbours gain, or there'd be a hole following it about)
      const up = d * 0.62;
      this.stir(o);
      h[o] = Math.max(-MOST, Math.min(MOST, h[o] - up * 0.35));
      for (const q of [o - 1, o + 1, o - n, o + n]) if (this.wet[q]) h[q] = Math.max(-MOST, Math.min(MOST, h[q] + up * 0.34));
    };
    for (const o of this.touched) lift(o);
    for (const o of this.touchedWas) if (!sunk[o]) lift(o);
    for (const o of this.touchedWas) was[o] = 0;
    [this.sunk, this.was] = [was, sunk];
    this.touchedWas.length = 0;
    for (const o of this.touched) this.touchedWas.push(o);
    this.touched.length = 0;

    this.still += dt;
    if (this.still > LASTS * 1.8) return;
    this.owed = Math.min(this.owed + dt, TICK * 5);
    let went = false;
    // (a frame that's a hair short of a step still gets one)
    while (this.owed >= TICK * 0.98) {
      this.owed -= TICK;
      this.tick();
      went = true;
    }
    if (went) this.picture();
  }

  /** (most of the grid's flat most of the time: only the rows with something going on in or beside them are worked out) */
  private stir(o: number) {
    this.busy[(o / this.n) | 0] = 1;
  }

  private tick() {
    const { n, h, v, foam, wet, busy, next } = this;
    const pull = (SPEED / this.cell) ** 2 * TICK;
    const fade = Math.exp(-TICK / LASTS);
    const thin = Math.exp(-TICK / FOAM_LASTS);
    const last = n - 1;
    for (let r = 1; r < last; r++) {
      if (!busy[r] && !busy[r - 1] && !busy[r + 1]) continue;
      const rowEdge = Math.min(r, last - r);
      const from = r * n;
      for (let c = 1; c < last; c++) {
        const o = from + c;
        if (wet[o] === 0) continue;
        const y = h[o];
        // (off a bank it comes back: the land's as high as the water beside it)
        const sum = (wet[o - 1] ? h[o - 1] : y) + (wet[o + 1] ? h[o + 1] : y) + (wet[o - n] ? h[o - n] : y) + (wet[o + n] ? h[o + n] : y);
        let s = (v[o] + (sum - 4 * y) * pull) * fade;
        const edge = rowEdge < c ? (rowEdge < last - c ? rowEdge : last - c) : c < last - c ? c : last - c;
        if (edge < RIM) s *= 0.86 + (0.14 * edge) / RIM;
        v[o] = s;
      }
    }
    next.fill(0);
    for (let r = 1; r < last; r++) {
      if (!busy[r] && !busy[r - 1] && !busy[r + 1]) continue;
      let most = 0;
      for (let o = r * n + 1, end = r * n + last; o < end; o++) {
        if (wet[o] === 0) continue;
        let y = (h[o] + v[o] * TICK) * 0.9992;
        if (y > MOST) y = MOST;
        else if (y < -MOST) y = -MOST;
        h[o] = y;
        const a = foam[o];
        const near = foam[o - 1] + foam[o + 1] + foam[o - n] + foam[o + n];
        if (a + near > 0.004) foam[o] = (a + (near - 4 * a) * SOAK) * thin;
        else if (a) foam[o] = 0;
        const e = (y < 0 ? -y : y) + a * 0.1;
        if (e > most) most = e;
      }
      if (most > 0.0004) next[r] = 1;
    }
    busy.set(next);
  }

  private picture() {
    const { n, h, foam, data, wet, busy, drawn } = this;
    const run = 1 / (2 * this.cell);
    for (let r = 1; r < n - 1; r++) {
      const on = busy[r] || busy[r - 1] || busy[r + 1];
      // (gone flat: once more, to say so)
      if (!on && !drawn[r]) continue;
      drawn[r] = on ? 1 : 0;
      for (let o = r * n + 1, end = r * n + n - 1, k = o * 4; o < end; o++, k += 4) {
        const y = on ? h[o] : 0;
        data[k] = y;
        data[k + 1] = on ? foam[o] : 0;
        data[k + 2] = on ? ((wet[o + 1] ? h[o + 1] : y) - (wet[o - 1] ? h[o - 1] : y)) * run : 0;
        data[k + 3] = on ? ((wet[o + n] ? h[o + n] : y) - (wet[o - n] ? h[o - n] : y)) * run : 0;
      }
    }
    this.version++;
  }

  /** How high the ripples stand at a place (m), smoothed between cells */
  at(x: number, z: number): number {
    const { n, cell, h } = this;
    const [u, w] = [(x - this.x0) / cell, (z - this.z0) / cell];
    const [c, r] = [Math.floor(u), Math.floor(w)];
    if (!(c >= 0 && r >= 0 && c < n - 1 && r < n - 1)) return 0;
    const [a, b] = [u - c, w - r];
    const o = r * n + c;
    return (h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + n] * (1 - a) + h[o + n + 1] * a) * b;
  }

  /** All of the water in it, over the level (m³): what's pushed aside has to have gone somewhere */
  volume() {
    let sum = 0;
    for (const y of this.h) sum += y;
    return sum * this.cell * this.cell;
  }
}
