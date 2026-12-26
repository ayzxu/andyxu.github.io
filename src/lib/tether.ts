/* tether — the cable that hangs from the floating machine and runs off the
   bottom of the frame: the Mac's coiled keyboard cord, the iPhone's charging
   cable. It's drawn once, hanging still, and swung from the plug as the
   machine bobs and rolls (`tetherSwing`): moving a picture of it costs
   nothing, where winding its coils afresh and repainting them every frame was
   half the work of the whole film.

   The hang is one cubic Bézier: straight down out of the plug, through a sag,
   to a point off-frame. A coiled cord winds loops along that curve: a circle
   travelling down the cable, seen side-on, is a prolate cycloid, which is
   exactly the look of a telephone cord. All in scene units. */

export type Tether = {
  /** Where it plugs into the machine, with the machine at rest */
  port: { x: number; y: number };
  /** How far it falls straight out of the plug before it starts to curve */
  drop: number;
  /** The low point the cable sags through */
  sag: { x: number; y: number };
  /** Where it leaves the frame */
  end: { x: number; y: number };
  /** Coil radius and the length of cable per loop; radius 0 = a plain cable */
  coil: { radius: number; pitch: number };
  /** Straight length at the plug before the coils start */
  lead: number;
};

type Pt = { x: number; y: number };

function bezier(p0: Pt, p1: Pt, p2: Pt, p3: Pt, u: number): Pt {
  const v = 1 - u;
  const a = v * v * v;
  const b = 3 * v * v * u;
  const c = 3 * v * u * u;
  const d = u * u * u;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

/** How finely the centreline is sampled */
const N = 96;

/** The cable as it hangs from the port with the machine at rest: the line
    down its middle, and how far along that each point is */
function centreline(t: Tether, frameBottom: number): { line: Pt[]; arc: number[] } {
  const p0 = t.port;
  const p1 = { x: t.port.x, y: t.port.y + t.drop };
  // (some to spare, and more the longer it is: it lifts as it swings)
  const spare = 40 + Math.max(0, frameBottom - t.port.y) * 0.05;
  const reach = Math.max(1, (frameBottom + spare - t.sag.y) / (t.end.y - t.sag.y));
  const p3 = {
    x: t.sag.x + (t.end.x - t.sag.x) * reach,
    y: t.sag.y + (t.end.y - t.sag.y) * reach,
  };
  const line: Pt[] = [];
  const arc: number[] = [0];
  for (let i = 0; i <= N; i++) {
    line.push(bezier(p0, p1, t.sag, p3, i / N));
    if (i > 0) {
      arc.push(arc[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y));
    }
  }
  return { line, arc };
}

export type TetherPath = {
  /** What's drawn, loops and all */
  d: string;
  /** A point so far along it (0 the plug, 1 the far end), and which way it
      runs there (radians) */
  at: (share: number) => { x: number; y: number; angle: number };
  /** From the plug to the far end (scene units) */
  length: number;
};

/** The cable's path. `frameBottom` is how far down the frame ever goes
    (scene units): the cable is paid out until it's past that, so its end
    never shows when the camera stands back. */
export function tetherPath(t: Tether, frameBottom = 0): TetherPath {
  const { line, arc } = centreline(t, frameBottom);
  const total = arc[N];
  const at = (share: number) => {
    const s = Math.min(1, Math.max(0, share)) * total;
    let i = 0;
    while (i < N - 1 && arc[i + 1] < s) i++;
    const f = (s - arc[i]) / Math.max(1e-6, arc[i + 1] - arc[i]);
    const [a, b] = [line[i], line[i + 1]];
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, angle: Math.atan2(b.y - a.y, b.x - a.x) };
  };

  const { radius, pitch } = t.coil;
  if (radius <= 0) {
    let d = `M${line[0].x.toFixed(2)} ${line[0].y.toFixed(2)}`;
    for (let i = 1; i <= N; i++) d += `L${line[i].x.toFixed(2)} ${line[i].y.toFixed(2)}`;
    return { d, at, length: total };
  }

  // Walk the centreline at a fixed step, winding the coil around it.
  const step = pitch / 14;
  let d = '';
  let first = true;
  let seg = 0;
  for (let s = 0; s <= total; s += step) {
    while (seg < N - 1 && arc[seg + 1] < s) seg++;
    const f = (s - arc[seg]) / Math.max(1e-6, arc[seg + 1] - arc[seg]);
    const a = line[seg];
    const b = line[seg + 1];
    const c = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const tx = (b.x - a.x) / len;
    const ty = (b.y - a.y) / len;
    // Coils swell in just past the plug's straight lead.
    const r = radius * Math.min(1, Math.max(0, (s - t.lead) / (pitch * 1.5)));
    const phi = ((s - t.lead) / pitch) * Math.PI * 2;
    const along = r * 0.95 * Math.sin(phi);
    const across = r * (1 - Math.cos(phi));
    const pt = { x: c.x + tx * along - ty * across, y: c.y + ty * along + tx * across };
    d += `${first ? 'M' : 'L'}${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`;
    first = false;
  }
  return { d, at, length: total };
}

/** How the cable's moved as the machine floats: with its plug (scene units),
    and swung about it (degrees) so that its slack, down at the sag, lags
    behind by `sway` */
export function tetherSwing(t: Tether, plug: Pt, sway: Pt): { x: number; y: number; turn: number } {
  const x = plug.x - t.port.x;
  const y = plug.y - t.port.y;
  return { x, y, turn: ((x - sway.x) / (t.sag.y - t.port.y)) * SLACK * (180 / Math.PI) };
}
/** (a little less than it would: the far end swings further than the sag) */
const SLACK = 0.6;
