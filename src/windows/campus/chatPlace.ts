/* chatPlace — where on the screen what somebody says goes: over their head,
   or, if they're off the edge of it or behind you, at the edge nearest them. */

export type Put = {
  /** its foot, in the middle (px) */
  x: number;
  y: number;
  /** how big it's drawn */
  k: number;
  /** held at the edge: they're out of the picture */
  edge: boolean;
};

/** clear of the edge of the picture on each side (px): the buttons are along the top, the stick and the map along the foot */
export const CLEAR = { side: 10, top: 56, foot: 96 };
/** past this far off it's drawn smaller, down to this size by there (m) */
const NEAR = 10;
const FAR = 60;
const SMALLEST = 0.78;

/**
 * `right`, `up`, `ahead`: their head from the camera (m); `tan`: the tangent
 * of half its view's height; the picture's size, and that of what's said (px).
 */
export function placeSaid(right: number, up: number, ahead: number, tan: number, W: number, H: number, w: number, h: number, out: Put): Put {
  const far = Math.hypot(right, up, ahead);
  const k = 1 - (1 - SMALLEST) * Math.min(1, Math.max(0, (far - NEAR) / (FAR - NEAR)));
  const behind = ahead < 0.05;
  const scale = H / 2 / tan;
  // (behind you: off whichever side's the shorter way round)
  const x = behind ? (right >= 0 ? Infinity : -Infinity) : W / 2 + (right / ahead) * scale;
  const y = behind ? H * 0.45 : H / 2 - (up / ahead) * scale;
  const half = Math.min((w * k) / 2, W / 2 - CLEAR.side);
  out.k = k;
  out.x = Math.min(W - CLEAR.side - half, Math.max(CLEAR.side + half, x));
  // (its foot: so the top of it has to be clear too)
  const top = Math.min(CLEAR.top + h * k, H - CLEAR.foot);
  out.y = Math.min(H - CLEAR.foot, Math.max(top, y));
  out.edge = behind || x < 0 || x > W || y < 0 || y > H;
  return out;
}

/** what's said by people stood together, kept this far apart (px) */
const APART = 4;
/** One of several to be placed: where its foot is, and how big it comes out */
export type Box = { x: number; y: number; w: number; h: number };
/** Each lifted clear of the ones before it in the list (so the first stays
    where it is: put whoever's nearest there). Off the top there's nowhere
    left to go, and it stays under the buttons. */
export function spread(boxes: Box[]) {
  for (let i = 1; i < boxes.length; i++) {
    const b = boxes[i];
    // (lifted over one, it may come up against another)
    for (let again = true; again; ) {
      again = false;
      for (let j = 0; j < i; j++) {
        const o = boxes[j];
        if (Math.abs(b.x - o.x) * 2 >= b.w + o.w || b.y <= o.y - o.h - APART + 0.01 || b.y - b.h >= o.y + APART) continue;
        b.y = o.y - o.h - APART;
        again = true;
      }
    }
    b.y = Math.max(b.y, CLEAR.top + b.h);
  }
}
