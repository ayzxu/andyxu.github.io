/* bayLook — what San Francisco is painted with (bayMesh.ts says what there
   is to paint, bayCity.ts where it goes): every kind of wall in one texture
   array, a layer each; the kit of windows, doors, garage doors, shop fronts
   and signs in one picture; the ironwork, cut out.

   Each is painted once, on canvases, in metres. Beside the colour goes a
   mask: what takes the building's paint (its walls, its trim), what keeps
   its own colour (a sign's lettering, a roll-down shutter) and what's glass.
   Glass isn't painted: it's dark, it reflects the sky, some of it has a
   blind down, and after dark some of it is lit.

   Painting it all takes a second or so, so it's done a layer at a time
   (`steps`), while the first chunks are on their way. */

import * as THREE from 'three';
import { IRONS, KIT_SIDE, LAYERS, PART, type Iron, type Layer, type Part } from './bayMesh';

type C2 = CanvasRenderingContext2D;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

const TINTED = '#fff';
const OWN = '#808080';
const GLASS = '#000';

/** Paints a colour and a mask together, in metres */
class Brush {
  c: C2;
  m: C2;
  /** pixels to the metre */
  k: number;
  constructor(c: C2, m: C2, k: number) {
    this.c = c;
    this.m = m;
    this.k = k;
  }
  /** a rectangle that takes the building's paint, this light */
  wall(l: number, x: number, y: number, w: number, h: number) {
    const v = Math.round(Math.max(0, Math.min(1, l)) * 255);
    this.c.fillStyle = `rgb(${v},${v},${v})`;
    this.c.fillRect(x, y, w, h);
    this.m.fillStyle = TINTED;
    this.m.fillRect(x, y, w, h);
  }
  /** …that keeps a colour of its own */
  own(col: string, x: number, y: number, w: number, h: number) {
    this.c.fillStyle = col;
    this.c.fillRect(x, y, w, h);
    this.m.fillStyle = OWN;
    this.m.fillRect(x, y, w, h);
  }
  /** shade or light laid over whatever's there */
  shade(a: number, x: number, y: number, w: number, h: number) {
    this.c.fillStyle = a > 0 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${-a})`;
    this.c.fillRect(x, y, w, h);
  }
  /** shade that fades down (or up) over a rectangle */
  fade(a0: number, a1: number, x: number, y: number, w: number, h: number, across = false) {
    const g = across ? this.c.createLinearGradient(x, 0, x + w, 0) : this.c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, `rgba(0,0,0,${a0})`);
    g.addColorStop(1, `rgba(0,0,0,${a1})`);
    this.c.fillStyle = g;
    this.c.fillRect(x, y, w, h);
  }
  /** a pane of glass: the room's dark, paler at its foot; `cloth`: drapes at its sides (1), a blind part down (2), nets (3) */
  glass(x: number, y: number, w: number, h: number, cloth = 0, tone = 1) {
    const g = this.c.createLinearGradient(0, y, 0, y + h);
    const t = (v: number) => Math.round(v * tone);
    g.addColorStop(0, `rgb(${t(48)},${t(57)},${t(64)})`);
    g.addColorStop(0.45, `rgb(${t(34)},${t(40)},${t(45)})`);
    g.addColorStop(1, `rgb(${t(58)},${t(60)},${t(60)})`);
    this.c.fillStyle = g;
    this.c.fillRect(x, y, w, h);
    if (cloth === 1) {
      this.c.fillStyle = 'rgba(214,205,188,0.78)';
      for (const [a, b] of [[x, w * 0.24], [x + w * 0.76, w * 0.24]]) this.c.fillRect(a, y, b, h);
      this.c.fillStyle = 'rgba(90,80,66,0.3)';
      for (let i = 0; i < 3; i++) for (const a of [x, x + w * 0.76]) this.c.fillRect(a + (w * 0.24 * (i + 0.4)) / 3, y, w * 0.025, h);
    } else if (cloth === 2) {
      this.c.fillStyle = 'rgba(222,214,196,0.85)';
      this.c.fillRect(x, y, w, h * 0.48);
      this.c.fillStyle = 'rgba(0,0,0,0.25)';
      this.c.fillRect(x, y + h * 0.47, w, h * 0.02);
    } else if (cloth === 3) {
      this.c.fillStyle = 'rgba(226,222,212,0.5)';
      this.c.fillRect(x, y, w, h);
    }
    this.m.fillStyle = GLASS;
    this.m.fillRect(x, y, w, h);
  }
  /** the same drawing in both */
  both(col: string, mask: string, draw: (c: C2) => void) {
    this.c.fillStyle = this.c.strokeStyle = col;
    draw(this.c);
    this.m.fillStyle = this.m.strokeStyle = mask;
    draw(this.m);
  }
  /** lettering, in the middle of a box, as big as fits */
  text(words: string, x: number, y: number, w: number, h: number, col: string, font: string, mask = OWN, spacing = 0) {
    for (const [ctx, fill] of [[this.c, col], [this.m, mask]] as const) {
      ctx.save();
      const t = ctx.getTransform();
      ctx.setTransform(1, 0, 0, 1, t.e + x * t.a, t.f + y * t.d);
      const [pw, ph] = [w * t.a, h * t.d];
      ctx.font = font.replace('$', `${Math.floor(ph * 0.86)}px`);
      if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing * ph}px`;
      const wide = ctx.measureText(words).width;
      ctx.fillStyle = fill;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.translate(pw / 2, ph / 2);
      const fit = Math.min(1, pw / (wide || 1));
      ctx.scale(fit, Math.min(1, fit * 1.35));
      ctx.fillText(words, 0, ph * 0.04);
      ctx.restore();
    }
  }
}

/** Fine speckle, in metres */
function speckle(b: Brush, w: number, h: number, seed: number, amount: number, size = 0.03, many = 2600) {
  const r = rng(seed);
  for (let i = 0; i < many; i++) {
    b.c.fillStyle = r() < 0.5 ? `rgba(0,0,0,${amount * r()})` : `rgba(255,255,255,${amount * r()})`;
    b.c.fillRect(r() * w, r() * h, size * (0.5 + r()), size * (0.5 + r()));
  }
}

/** Boards lapped one over the next */
function lapped(b: Brush, w: number, h: number, board: number, seed: number) {
  const n = Math.round(h / board);
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const y = i * board;
    b.wall(0.93 + 0.05 * r(), 0, y, w, board);
    b.fade(0.3, 0, 0, y, w, board * 0.2);
    b.shade(-0.18, 0, y + board * 0.86, w, board * 0.08);
    b.shade(0.3, 0, y + board * 0.95, w, board * 0.05);
  }
}

/* --- The walls -------------------------------------------------------------------------- */

/** A double-hung window in a plain wall: its frame, two sashes, its sill */
function hung(b: Brush, x: number, y: number, w: number, h: number, cloth = 0, across = 1, frame = 0.94) {
  b.shade(0.35, x - 0.02, y - 0.02, w + 0.04, h + 0.05);
  b.wall(frame, x, y, w, h);
  const f = 0.055;
  const half = (h - f * 3) / 2;
  const pw = (w - f * (across + 1)) / across;
  for (let i = 0; i < across; i++) {
    b.glass(x + f + i * (pw + f), y + f, pw, half, cloth);
    b.glass(x + f + i * (pw + f), y + f * 2 + half, pw, half, cloth === 2 ? 0 : cloth);
  }
  b.fade(0.5, 0, x + f, y + f, w - f * 2, 0.12);
  b.wall(0.98, x - 0.06, y + h, w + 0.12, 0.07);
  b.shade(0.32, x - 0.06, y + h + 0.07, w + 0.12, 0.05);
}

const WALLS: Record<Layer, (b: Brush, w: number, h: number) => void> = {
  stucco(b, w, h) {
    b.wall(0.955, 0, 0, w, h);
    speckle(b, w, h, 1, 0.035, 0.022, 9000);
    const r = rng(2);
    for (let i = 0; i < 14; i++) b.shade(0.012 + 0.015 * r(), r() * w * 0.7, r() * h, 0.4 + r(), 0.05 + 0.25 * r());
  },
  brick(b, w, h) {
    b.wall(1, 0, 0, w, h);
    const r = rng(3);
    const course = h / 32;
    const unit = w / 11;
    for (let row = 0; row < 32; row++)
      for (let k = -1; k < 12; k++) {
        const x = k * unit + (row % 2 ? unit / 2 : 0);
        b.wall(0.78 + 0.16 * r() - (r() < 0.08 ? 0.16 : 0), x + 0.005, row * course + 0.005, unit - 0.011, course - 0.012);
      }
    speckle(b, w, h, 4, 0.08);
  },
  boards(b, w, h) {
    lapped(b, w, h, 0.2, 5);
    speckle(b, w, h, 6, 0.035);
  },
  scales(b, w, h) {
    // rows of round-ended shingles
    b.wall(0.72, 0, 0, w, h);
    const rows = 8;
    const across = 10;
    const [sw, sh] = [w / across, h / rows];
    const r = rng(7);
    for (let row = rows; row >= -1; row--)
      for (let k = -1; k <= across; k++) {
        const x = (k + (row % 2 ? 0.5 : 0)) * sw;
        const y = row * sh;
        b.both('rgba(0,0,0,0.45)', TINTED, (c) => {
          c.beginPath();
          c.rect(x, y, sw, sh * 0.62);
          c.arc(x + sw / 2, y + sh * 0.64, sw / 2, 0, Math.PI);
          c.fill();
        });
        const v = Math.round(225 + 25 * r());
        b.both(`rgb(${v},${v},${v})`, TINTED, (c) => {
          c.beginPath();
          c.rect(x + 0.006, y - 0.02, sw - 0.012, sh * 0.6);
          c.arc(x + sw / 2, y + sh * 0.58, sw / 2 - 0.006, 0, Math.PI);
          c.fill();
        });
      }
  },
  smooth(b, w, h) {
    b.wall(0.97, 0, 0, w, h);
    speckle(b, w, h, 8, 0.03, 0.06, 1500);
  },
  concrete(b, w, h) {
    b.wall(0.93, 0, 0, w, h);
    speckle(b, w, h, 9, 0.05, 0.028, 8000);
    const r = rng(10);
    for (let i = 0; i < 9; i++) b.fade(0.09 * r(), 0, r() * w, r() * h * 0.5, 0.1 + 0.3 * r(), 1.4);
    for (const y of [0, h / 2]) b.shade(0.16, 0, y, w, 0.015);
    for (const x of [0, w / 2]) b.shade(0.12, x, 0, 0.012, h);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) b.shade(0.22, (i + 0.5) * (w / 4), (j + 0.5) * (h / 4), 0.03, 0.03);
  },
  steel(b, w, h) {
    b.wall(0.93, 0, 0, w, h);
    const rib = w / 15;
    for (let i = 0; i < 15; i++) {
      b.fade(0.28, 0, i * rib, 0, rib * 0.4, h, true);
      b.shade(-0.25, i * rib + rib * 0.45, 0, rib * 0.2, h);
      b.fade(0, 0.18, i * rib + rib * 0.65, 0, rib * 0.35, h, true);
    }
    b.shade(0.2, 0, h * 0.5, w, 0.02);
    speckle(b, w, h, 11, 0.04);
  },
  tiles(b, w, h) {
    b.wall(0.86, 0, 0, w, h);
    const r = rng(12);
    const [cw, ch] = [w / 10, h / 6];
    for (let j = 0; j < 6; j++)
      for (let i = 0; i < 10; i++) {
        const [x, y] = [i * cw, j * ch];
        b.wall(0.78 + 0.22 * r(), x, y, cw, ch);
        b.fade(0.55, 0, x, y, cw * 0.32, ch, true);
        b.shade(-0.18, x + cw * 0.42, y, cw * 0.18, ch);
        b.fade(0, 0.5, x + cw * 0.68, y, cw * 0.32, ch, true);
        b.fade(0.5, 0, x, y, cw, ch * 0.16);
      }
    speckle(b, w, h, 13, 0.08);
  },
  stone(b, w, h) {
    b.wall(0.9, 0, 0, w, h);
    const r = rng(14);
    for (let j = 0; j < 4; j++)
      for (let i = -1; i < 2; i++) {
        const [bw, bh] = [w / 2, h / 4];
        const [x, y] = [i * bw + (j % 2 ? bw / 2 : 0) + (j % 2 ? 0 : 0), j * bh];
        for (const q of [x, x + w]) {
          b.wall(0.9 + 0.08 * r(), q + 0.02, y + 0.02, bw - 0.03, bh - 0.03);
          b.shade(0.3, q, y, bw, 0.018);
          b.shade(0.22, q, y, 0.015, bh);
          b.shade(-0.35, q + 0.02, y + 0.02, bw - 0.04, 0.015);
        }
      }
    speckle(b, w, h, 15, 0.06, 0.04, 3600);
  },
  shingles(b, w, h) {
    const r = rng(16);
    const [rows, tabs] = [24, 13];
    for (let j = 0; j < rows; j++)
      for (let i = -1; i <= tabs; i++) b.wall(0.76 + 0.22 * r(), (i + (j % 2 ? 0.5 : 0)) * (w / tabs) + 0.008, j * (h / rows), w / tabs - 0.016, h / rows);
    for (let j = 1; j <= rows; j++) b.shade(0.32, 0, j * (h / rows) - 0.022, w, 0.022);
    speckle(b, w, h, 17, 0.12, 0.03, 4200);
  },
  roof(b, w, h) {
    // tar and gravel, or a painted membrane: seams, patches, where water stood
    b.wall(0.9, 0, 0, w, h);
    speckle(b, w, h, 18, 0.09, 0.14, 9000);
    const r = rng(19);
    for (let i = 0; i < 16; i++) {
      const [x, y, q] = [r() * w, r() * h, 0.6 + 2.2 * r()];
      const g = b.c.createRadialGradient(x, y, 0, x, y, q);
      g.addColorStop(0, `rgba(40,36,30,${0.08 + 0.12 * r()})`);
      g.addColorStop(1, 'rgba(40,36,30,0)');
      b.c.fillStyle = g;
      b.c.fillRect(x - q, y - q, q * 2, q * 2);
    }
    for (let i = 0; i < 10; i++) b.shade(-0.07 - 0.1 * r(), r() * w, r() * h, 0.6 + 2 * r(), 0.5 + 1.4 * r());
    for (let i = 0; i < 24; i++) b.shade(0.1, 0, i, w, 0.035);
  },
  planks(b, w, h) {
    const r = rng(20);
    const n = 18;
    for (let j = 0; j < n; j++) {
      const y = (j * h) / n;
      b.wall(0.78 + 0.2 * r(), 0, y, w, h / n);
      b.shade(0.45, 0, y, w, 0.014);
      const cut = r() * w;
      b.shade(0.4, cut, y, 0.012, h / n);
      for (let i = 0; i < 5; i++) b.shade(0.07 * r(), 0, y + r() * (h / n), w, 0.008);
    }
    speckle(b, w, h, 21, 0.08);
  },
  brackets(b, w, h) {
    b.wall(0.9, 0, 0, w, h);
    b.fade(0.42, 0.06, 0, 0, w, h * 0.45);
    // the panel between
    b.shade(0.22, w * 0.3 + 0.12, h * 0.26, w * 0.55, h * 0.46);
    b.wall(0.84, w * 0.3 + 0.15, h * 0.3, w * 0.5, h * 0.38);
    // a scrolled bracket
    const x = w * 0.09;
    b.shade(0.5, x + 0.2, h * 0.05, 0.05, h * 0.86);
    b.wall(1, x, 0, 0.2, h * 0.92);
    b.fade(0.35, 0, x, 0, 0.07, h * 0.92, true);
    b.shade(0.35, x, h * 0.42, 0.2, 0.02);
    b.shade(0.35, x, h * 0.86, 0.2, 0.04);
    b.shade(0.25, x + 0.07, h * 0.5, 0.06, h * 0.3);
    b.wall(0.96, 0, h * 0.93, w, h * 0.07);
    b.shade(0.3, 0, h * 0.985, w, h * 0.015);
  },
  dentils(b, w, h) {
    b.wall(0.94, 0, 0, w, h);
    b.fade(0.35, 0.05, 0, 0, w, h * 0.35);
    for (let i = 0; i < 5; i++) {
      const x = (i + 0.2) * (w / 5);
      b.shade(0.5, x + 0.015, h * 0.12, w / 5 * 0.62 + 0.012, h * 0.4);
      b.wall(1, x, h * 0.08, (w / 5) * 0.62, h * 0.38);
    }
    b.shade(0.25, 0, h * 0.62, w, 0.012);
    b.shade(0.25, 0, h * 0.94, w, 0.02);
  },
  panel(b, w, h) {
    b.wall(0.97, 0, 0, w, h);
    b.shade(0.4, w * 0.06, h * 0.14, w * 0.88, h * 0.72);
    b.wall(0.86, w * 0.08, h * 0.2, w * 0.84, h * 0.62);
    b.shade(-0.4, w * 0.08, h * 0.78, w * 0.84, h * 0.04);
  },
  rear(b, w, h) {
    // the back of a house: boards and a plain sash
    lapped(b, w, h, h / 15, 22);
    hung(b, w * 0.5 - 0.5, h * 0.24, 1, 1.55, 1);
  },
  flats(b, w, h) {
    b.wall(0.955, 0, 0, w, h);
    speckle(b, w, h, 23, 0.035, 0.024, 4600);
    hung(b, w * 0.5 - 0.55, h * 0.2, 1.1, 1.7, 0);
    b.shade(0.06, 0, h - 0.02, w, 0.02);
  },
  beaux(b, w, h) {
    // terracotta: a pier, a pair of tall sashes between slighter ones, a panel under them
    b.wall(0.95, 0, 0, w, h);
    speckle(b, w, h, 24, 0.03, 0.024, 4600);
    for (const y of [0, h * 0.25, h * 0.5, h * 0.75]) for (const x of [0, w - 0.34]) b.shade(0.1, x, y, 0.34, 0.014);
    const [x0, x1] = [0.42, w - 0.42];
    b.shade(0.3, x0 - 0.03, 0.42, 0.03, h - 0.42);
    const each = (x1 - x0 - 0.2) / 2;
    for (let i = 0; i < 2; i++) hung(b, x0 + i * (each + 0.2), 0.5, each, 2.15, i ? 2 : 0);
    b.shade(0.18, x0 + 0.06, 2.98, x1 - x0 - 0.12, 0.42);
    b.wall(0.9, x0 + 0.12, 3.03, x1 - x0 - 0.24, 0.32);
    b.wall(1, 0, h - 0.13, w, 0.1);
    b.shade(0.28, 0, h - 0.03, w, 0.03);
  },
  pairs(b, w, h) {
    b.wall(0.955, 0, 0, w, h);
    speckle(b, w, h, 25, 0.035, 0.024, 4600);
    const each = (w - 1) / 2;
    for (let i = 0; i < 2; i++) {
      const x = 0.4 + i * (each + 0.2);
      hung(b, x, 0.62, each, 2.05, 0, 2);
      b.shade(0.3, x, 1.2, each, 0.05);
    }
    b.shade(0.1, 0, h - 0.02, w, 0.02);
  },
  ribbon(b, w, h) {
    b.wall(0.955, 0, 0, w, h);
    speckle(b, w, h, 26, 0.03, 0.028, 3600);
    b.shade(0.5, 0, 0.78, w, 1.96);
    for (let i = 0; i < 3; i++) b.glass((i * w) / 3 + 0.03, 0.82, w / 3 - 0.06, 1.88, i === 1 ? 2 : 0);
    b.fade(0.55, 0, 0, 0.82, w, 0.22);
    b.wall(1, 0, 2.72, w, 0.06);
    b.shade(0.2, 0, 2.78, w, 0.04);
    b.shade(0.13, 0, 0, 0.015, h);
  },
  grid(b, w, h) {
    // an egg crate of concrete, the glass deep in it
    b.wall(0.95, 0, 0, w, h);
    speckle(b, w, h, 27, 0.035, 0.028, 3600);
    const f = 0.3;
    b.wall(0.42, f, f, w - f * 2, h - f * 2 - 0.2);
    b.glass(f + 0.14, f + 0.34, w - f * 2 - 0.2, h - f * 2 - 0.66);
    b.shade(0.45, w / 2 - 0.03, f + 0.34, 0.06, h - f * 2 - 0.66);
    b.fade(0.8, 0.1, f, f, w - f * 2, 0.6);
    b.fade(0.6, 0, f, f, 0.24, h - f * 2 - 0.2, true);
    b.wall(1, f, h - f - 0.24, w - f * 2, 0.07);
  },
  fins(b, w, h) {
    // dark glass between ribs that run the whole way up
    b.wall(0.62, 0, 0, w, h);
    b.glass(0.2, 0.1, w - 0.4, 2.35, 0, 0.8);
    b.wall(0.5, 0.2, 2.5, w - 0.4, h - 2.55);
    b.shade(0.35, 0.2, 2.45, w - 0.4, 0.05);
    for (const x of [0, w - 0.17]) {
      b.wall(1, x, 0, 0.17, h);
      b.fade(0.3, 0, x, 0, 0.09, h, true);
    }
    b.fade(0.55, 0, 0.17, 0, 0.16, h, true);
  },
  glass(b, w, h) {
    for (let i = 0; i < 2; i++) {
      b.glass((i * w) / 2, 0, w / 2, h * 0.76, 0, 1.35);
      b.glass((i * w) / 2, h * 0.76, w / 2, h * 0.24, 0, 0.95);
    }
    b.wall(0.72, 0, h * 0.755, w, 0.05);
    b.wall(0.72, 0, h - 0.05, w, 0.05);
    for (const x of [0, w / 2]) b.wall(0.85, x, 0, 0.055, h);
  },
  sky(b, w, h) {
    b.glass(0, 0, w, h, 0, 1.5);
    b.wall(1, 0, 0, 0.07, h);
    b.shade(0.4, 0.07, 0, 0.03, h);
    b.wall(0.9, 0, h - 0.32, w, 0.08);
    b.shade(0.35, 0, h - 0.24, w, 0.24);
  },
  loft(b, w, h) {
    // brick piers, and steel sash from one to the next
    const r = rng(28);
    b.wall(0.98, 0, 0, w, h);
    for (let j = 0; j < 56; j++)
      for (let i = -1; i < 23; i++) b.wall(0.8 + 0.14 * r(), (i + (j % 2 ? 0.5 : 0)) * (w / 22) + 0.006, (j * h) / 56 + 0.006, w / 22 - 0.012, h / 56 - 0.013);
    const [x, y, ww, hh] = [0.55, 0.62, w - 1.1, 2.75];
    b.wall(1, x - 0.08, y - 0.22, ww + 0.16, 0.2);
    b.shade(0.5, x - 0.03, y - 0.03, ww + 0.06, hh + 0.05);
    const [nx, ny] = [8, 5];
    b.own('#3c4242', x, y, ww, hh);
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) b.glass(x + (i * ww) / nx + 0.022, y + (j * hh) / ny + 0.022, ww / nx - 0.044, hh / ny - 0.044, r() < 0.12 ? 3 : 0, 0.9 + 0.5 * r());
    b.fade(0.55, 0, x, y, ww, 0.25);
    b.wall(1, x - 0.1, y + hh, ww + 0.2, 0.13);
    b.shade(0.35, x - 0.1, y + hh + 0.13, ww + 0.2, 0.05);
  },
  condo(b, w, h) {
    b.wall(0.95, 0, 0, w, h);
    // a panel, a window to the floor, a balcony with glass before it
    b.glass(0.7, 0.3, 1.5, 2.6, 1, 1.1);
    b.own('#2c3032', 1.42, 0.3, 0.05, 2.6);
    b.wall(0.4, 2.7, 0.24, 2.9, 2.7);
    b.glass(2.8, 0.45, 2.7, 2.45, 2, 0.95);
    b.own('#2c3032', 4.1, 0.45, 0.06, 2.45);
    b.fade(0.75, 0.15, 2.7, 0.24, 2.9, 0.75);
    b.glass(2.62, 1.92, 3.05, 1, 0, 1.9);
    b.own('#d4d8d9', 2.6, 1.86, 3.1, 0.06);
    b.wall(0.86, 0, h - 0.18, w, 0.18);
    b.shade(0.25, 0, h - 0.02, w, 0.02);
    b.shade(0.12, 2.42, 0, 0.02, h);
  },
  lobby(b, w, h) {
    b.wall(0.93, 0, 0, w, h);
    speckle(b, w, h, 29, 0.03, 0.03, 2600);
    b.glass(0.4, 0.75, w - 0.8, h - 0.75, 0, 1.2);
    // the lit hall behind
    b.c.fillStyle = 'rgba(214,180,120,0.14)';
    b.c.fillRect(0.4, h * 0.45, w - 0.8, h * 0.55);
    for (const x of [0.4, w / 2 - 0.03, w - 0.46]) b.own('#4b4640', x, 0.75, 0.06, h - 0.75);
    b.own('#4b4640', 0.4, h - 2.5, w - 0.8, 0.07);
    b.fade(0.55, 0, 0.4, 0.75, w - 0.8, 0.4);
    b.wall(1, 0, 0.5, w, 0.1);
  },
  slots(b, w, h) {
    b.wall(0.93, 0, 0, w, h);
    speckle(b, w, h, 30, 0.04, 0.03, 3000);
    b.own('#1b1e20', 0.25, 0.35, w - 0.5, 1.35);
    b.c.fillStyle = 'rgba(160,165,170,0.25)';
    for (let i = 0; i < 2; i++) b.c.fillRect(0.7 + i * 2.7, 1.1, 1.8, 0.6);
    b.fade(0.6, 0, 0.25, 0.35, w - 0.5, 0.4);
    b.shade(0.15, 0, h - 0.02, w, 0.02);
  },
  walk(b, w, h) {
    // a pavement scored in three-foot squares, a century of gum on it
    b.wall(0.93, 0, 0, w, h);
    const r = rng(32);
    const n = 4;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) b.shade(0.1 * r() - 0.03, (i * w) / n, (j * h) / n, w / n, h / n);
    speckle(b, w, h, 33, 0.09, 0.035, 5200);
    for (let i = 0; i < 26; i++) {
      b.c.fillStyle = `rgba(40,38,36,${0.12 + 0.2 * r()})`;
      b.c.beginPath();
      b.c.arc(r() * w, r() * h, 0.018 + 0.022 * r(), 0, Math.PI * 2);
      b.c.fill();
    }
    for (let i = 0; i < n; i++) {
      b.shade(0.34, (i * w) / n, 0, 0.018, h);
      b.shade(0.34, 0, (i * h) / n, w, 0.018);
      b.shade(-0.2, (i * w) / n + 0.02, 0, 0.012, h);
    }
  },
  asphalt(b, w, h) {
    b.wall(0.9, 0, 0, w, h);
    speckle(b, w, h, 34, 0.2, 0.03, 9000);
  },
  leaves(b, w, h) {
    // a clipped hedge: leaves over leaves, the deeper ones in the dark (and it repeats)
    b.wall(0.34, 0, 0, w, h);
    const r = rng(61);
    for (let i = 0; i < 1500; i++) {
      const [x, y, a, l] = [r() * w, r() * h, r() * Math.PI, 0.035 + 0.03 * r()];
      const v = Math.round(255 * (0.4 + (0.55 * i) / 1500 + 0.1 * r()));
      b.both(`rgb(${v},${v},${Math.round(v * 0.93)})`, TINTED, (c) => {
        for (const ox of [-w, 0, w])
          for (const oy of [-h, 0, h]) {
            if (x + ox < -0.1 || x + ox > w + 0.1 || y + oy < -0.1 || y + oy > h + 0.1) continue;
            c.beginPath();
            c.ellipse(x + ox, y + oy, l, l * 0.55, a, 0, Math.PI * 2);
            c.fill();
          }
      });
    }
  },
  bloom(b, w, h) {
    // a hydrangea's head: dozens of little four-petalled flowers
    b.wall(0.62, 0, 0, w, h);
    const r = rng(62);
    for (let i = 0; i < 260; i++) {
      const [x, y, a, l] = [r() * w, r() * h, r() * Math.PI, 0.017];
      const v = Math.round(255 * (0.78 + 0.22 * r()));
      b.both(`rgb(${v},${v},${v})`, TINTED, (c) => {
        for (let k = 0; k < 4; k++) {
          const t = a + (k * Math.PI) / 2;
          c.beginPath();
          c.arc(x + Math.cos(t) * l, y + Math.sin(t) * l, l * 0.82, 0, Math.PI * 2);
          c.fill();
        }
      });
      b.shade(0.35, x - 0.004, y - 0.004, 0.008, 0.008);
    }
  },
  arcade(b, w, h) {
    // the base of a tower: cut stone, and a great arched window to a bay
    b.wall(0.92, 0, 0, w, h);
    const r = rng(31);
    for (let j = 0; j < 12; j++) {
      b.shade(0.28, 0, (j * h) / 12, w, 0.03);
      for (let i = 0; i < 4; i++) b.shade(0.18, ((i + (j % 2) * 0.5) * w) / 4, (j * h) / 12, 0.02, h / 12);
      b.shade(0.05 * r(), 0, (j * h) / 12, w, h / 12);
    }
    const [x0, x1, spring] = [0.85, w - 0.85, 2.6];
    const rad = (x1 - x0) / 2;
    const arch = (grow: number) => (c: C2) => {
      c.beginPath();
      c.moveTo(x0 - grow, h);
      c.lineTo(x0 - grow, spring);
      c.arc(w / 2, spring, rad + grow, Math.PI, 0);
      c.lineTo(x1 + grow, h);
      c.closePath();
      c.fill();
    };
    b.both('#fff', TINTED, arch(0.24));
    b.both('rgba(0,0,0,0.5)', TINTED, arch(0.03));
    b.c.save();
    b.m.save();
    for (const c of [b.c, b.m]) {
      arch(0)(c);
      c.clip();
    }
    b.glass(x0, 0.5, x1 - x0, h, 0, 1.1);
    b.own('#5a4a34', x0, 3.4, x1 - x0, 0.5);
    for (let i = 1; i < 4; i++) b.own('#5a4a34', x0 + (i * (x1 - x0)) / 4 - 0.03, 0.5, 0.06, h);
    b.own('#5a4a34', x0, 5.7, x1 - x0, 0.08);
    b.fade(0.6, 0, x0, 0.8, x1 - x0, 1.2);
    b.c.restore();
    b.m.restore();
    b.wall(1, 0, 0, w, 0.16);
    b.shade(0.35, 0, 0.16, w, 0.06);
  },
};

/* --- The kit --------------------------------------------------------------------------------- */

type Draw = (b: Brush, w: number, h: number) => void;

/** A sash window in its casing: the trim takes the paint. `head`: how much of its height is the head over it */
const sash = (head: number, opts: { arch?: boolean; cloth?: number; across?: number; hood?: boolean; upper?: number } = {}): Draw => (b, w, h) => {
  const side = Math.min(0.13, w * 0.14);
  b.wall(0.97, 0, 0, w, h);
  b.fade(0.16, 0, 0, 0, 0.03, h, true);
  b.shade(0.14, side - 0.035, head, 0.02, h - head);
  b.shade(0.14, w - side + 0.015, head, 0.02, h - head);
  if (opts.hood) {
    // a cornice over it, on two little brackets, and a carved panel
    b.shade(0.45, 0, 0.13, w, 0.07);
    b.wall(1, 0, 0, w, 0.13);
    b.shade(0.18, 0, 0.09, w, 0.015);
    b.shade(0.2, side, 0.24, w - side * 2, head - 0.32);
    b.wall(0.9, side + 0.03, 0.27, w - side * 2 - 0.06, head - 0.38);
    for (const x of [0.01, w - side + 0.01]) {
      b.wall(1, x, 0.13, side - 0.02, 0.26);
      b.shade(0.3, x, 0.37, side - 0.02, 0.03);
    }
  }
  const [x, y, ww, hh] = [side, head, w - side * 2, h - head - 0.13];
  const rise = opts.arch ? ww * 0.32 : 0;
  const shape = (g: number) => (c: C2) => {
    c.beginPath();
    c.moveTo(x - g, y + hh + g);
    c.lineTo(x - g, y);
    if (rise) c.quadraticCurveTo(x + ww / 2, y - rise * 2 - g * 2, x + ww + g, y);
    else c.lineTo(x + ww + g, y);
    c.lineTo(x + ww + g, y + hh + g);
    c.closePath();
    c.fill();
  };
  if (opts.arch) {
    b.both('rgba(0,0,0,0.35)', TINTED, shape(0.1));
    b.both('#fff', TINTED, shape(0.08));
    // its keystone
    b.shade(0.35, w / 2 - 0.09, y - rise - 0.2, 0.18, 0.22);
    b.wall(1, w / 2 - 0.075, y - rise - 0.21, 0.15, 0.21);
    // (and a hood moulding across the top)
    b.wall(1, 0, 0, w, 0.09);
    b.shade(0.35, 0, 0.09, w, 0.04);
  }
  b.both('rgba(10,10,10,0.75)', TINTED, shape(0.012));
  b.c.save();
  b.m.save();
  for (const c of [b.c, b.m]) {
    shape(0)(c);
    c.clip();
  }
  const f = 0.055;
  const y0 = y - rise;
  const all = hh + rise;
  const mid = all * (opts.upper ?? 0.5);
  b.wall(0.94, x, y0, ww, all);
  const n = opts.across ?? 1;
  const pw = (ww - f * (n + 1)) / n;
  for (let i = 0; i < n; i++) {
    b.glass(x + f + i * (pw + f), y0 + (rise ? 0 : f), pw, mid - f - (rise ? 0 : f * 0.5), opts.cloth ?? 0);
    b.glass(x + f + i * (pw + f), y0 + mid + f * 0.5, pw, all - mid - f * 1.8, opts.cloth === 2 ? 0 : (opts.cloth ?? 0));
  }
  b.fade(0.62, 0, x, y0, ww, 0.2 + rise);
  b.fade(0.35, 0, x, y0, 0.1, all, true);
  b.shade(0.4, x, y0 + mid + f * 0.4, ww, 0.02);
  b.c.restore();
  b.m.restore();
  b.wall(1, 0, h - 0.13, w, 0.08);
  b.shade(0.4, 0, h - 0.05, w, 0.05);
};

/** A panelled garage door */
const garage = (top: 'solid' | 'glazed' | 'boards' | 'flush'): Draw => (b, w, h) => {
  b.own('#55524c', 0, 0, w, h);
  b.wall(0.97, 0.05, 0.05, w - 0.1, h - 0.05);
  if (top === 'boards') {
    for (let i = 1; i < 17; i++) b.shade(0.28, 0.05 + (i * (w - 0.1)) / 17, 0.05, 0.014, h);
    for (let i = 0; i < 4; i++) b.glass(0.22 + i * 0.56, 0.24, 0.46, 0.36);
    b.shade(0.35, w / 2 - 0.01, 0.05, 0.025, h);
    b.own('#24221f', w / 2 - 0.12, h * 0.55, 0.05, 0.2);
    b.own('#24221f', w / 2 + 0.07, h * 0.55, 0.05, 0.2);
  } else if (top === 'flush') {
    for (let j = 1; j < 5; j++) b.shade(0.3, 0.05, (j * h) / 5, w - 0.1, 0.018);
    b.glass(0.12, 0.13, w - 0.24, 0.26, 3);
  } else {
    const [nx, ny] = [4, 4];
    for (let j = 0; j < ny; j++) {
      b.shade(0.35, 0.05, 0.05 + (j * (h - 0.05)) / ny, w - 0.1, 0.014);
      for (let i = 0; i < nx; i++) {
        const [pw, ph] = [(w - 0.1) / nx, (h - 0.05) / ny];
        const [x, y] = [0.05 + i * pw + 0.07, 0.05 + j * ph + 0.09];
        if (top === 'glazed' && j === 0) b.glass(x, y, pw - 0.14, ph - 0.17, 3);
        else {
          b.shade(0.3, x, y, pw - 0.14, ph - 0.17);
          b.wall(0.94, x + 0.02, y + 0.022, pw - 0.18, ph - 0.21);
        }
      }
    }
  }
  b.fade(0.55, 0, 0.05, 0.05, w - 0.1, 0.24);
  b.own('#3a3833', 0, h - 0.03, w, 0.03);
};

/** A shop's front: its frame in the trim's colour, a riser, big panes and a door (0 left, 1 middle, 2 right); `inside` paints what's behind the glass */
const front = (door: 0 | 1 | 2, inside: (b: Brush, x: number, y: number, w: number, h: number, r: () => number) => void, seed: number): Draw => (b, w, h) => {
  const r = rng(seed);
  b.wall(0.95, 0, 0, w, h);
  const riser = 0.5;
  const top = 0.12;
  const each = (w - 0.12) / 3;
  for (let i = 0; i < 3; i++) {
    const isDoor = i === (door === 0 ? 0 : door === 1 ? 1 : 2);
    const x = 0.06 + i * each + 0.05;
    const ww = each - 0.1;
    const hh = isDoor ? h - top - 0.05 : h - top - riser;
    b.shade(0.5, x - 0.02, top - 0.02, ww + 0.04, hh + 0.04);
    b.glass(x, top, ww, hh, 0, 0.95);
    b.c.save();
    b.c.beginPath();
    b.c.rect(x, top, ww, hh);
    b.c.clip();
    inside(b, x, top, ww, hh, r);
    b.c.restore();
    b.wall(0.94, x, top + 0.55, ww, 0.05);
    if (isDoor) {
      b.wall(0.94, x, top + 0.6, 0.09, hh - 0.6);
      b.wall(0.94, x + ww - 0.09, top + 0.6, 0.09, hh - 0.6);
      b.wall(0.94, x, top + hh - 0.26, ww, 0.26);
      b.own('#c8b67a', x + ww - 0.16, top + hh * 0.55, 0.035, 0.32);
      b.own('#e9e4d6', x + ww * 0.28, top + hh * 0.42, ww * 0.34, 0.2);
      b.fade(0.5, 0.1, x, top, ww, 0.5);
    } else {
      b.shade(0.18, x, h - riser + 0.08, ww, riser - 0.16);
      b.wall(0.88, x + 0.04, h - riser + 0.12, ww - 0.08, riser - 0.24);
    }
    b.fade(0.55, 0, x, top, ww, 0.28);
  }
  b.wall(1, 0, 0, w, 0.07);
  b.shade(0.3, 0, h - 0.04, w, 0.04);
};

const dots = (b: Brush, x: number, y: number, w: number, h: number, r: () => number, cols: string[], n: number, size: number) => {
  for (let i = 0; i < n; i++) {
    b.c.fillStyle = cols[Math.floor(r() * cols.length)];
    b.c.beginPath();
    b.c.arc(x + r() * w, y + r() * h, size * (0.7 + 0.6 * r()), 0, Math.PI * 2);
    b.c.fill();
  }
};
const warm = (b: Brush, x: number, y: number, w: number, h: number, a = 0.32) => {
  const g = b.c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, `rgba(255,206,138,${a})`);
  g.addColorStop(1, `rgba(190,120,60,${a * 0.6})`);
  b.c.fillStyle = g;
  b.c.fillRect(x, y, w, h);
};

const sign = (words: string, font: string, plate?: string, ink = '#f7efd9'): Draw => (b, w, h) => {
  if (plate) b.own(plate, 0, 0, w, h);
  else b.wall(0.95, 0, 0, w, h);
  b.shade(0.3, 0, h - 0.03, w, 0.03);
  b.shade(-0.25, 0, 0, w, 0.025);
  b.c.strokeStyle = 'rgba(255,255,255,0.35)';
  b.c.lineWidth = 0.018;
  b.c.strokeRect(0.06, 0.06, w - 0.12, h - 0.12);
  b.text(words, 0.2, 0.06, w - 0.4, h - 0.12, ink, font, OWN, 0.08);
};

const SERIF = "bold $ Georgia, 'Times New Roman', serif";
const SANS = "bold $ 'Helvetica Neue', Arial, sans-serif";
const NARROW = "900 $ 'Arial Narrow', Impact, 'Helvetica Neue', sans-serif";
const SCRIPT = "italic bold $ Georgia, serif";
const HAN = "bold $ 'Songti SC', 'Noto Serif CJK SC', 'Noto Sans CJK SC', 'PingFang SC', 'Microsoft YaHei', SimSun, sans-serif";

/** Lettering down a sign, one under the next */
const hung2 = (letters: string[], font: string, ink: string, plate?: string): Draw => (b, w, h) => {
  if (plate) b.own(plate, 0, 0, w, h);
  else b.wall(0.95, 0, 0, w, h);
  b.c.strokeStyle = ink;
  b.c.lineWidth = 0.03;
  b.c.strokeRect(0.05, 0.05, w - 0.1, h - 0.1);
  const each = (h - 0.3) / letters.length;
  letters.forEach((l, i) => b.text(l, 0.08, 0.15 + i * each, w - 0.16, each, ink, font));
};

const PARTS: Record<Part, Draw> = {
  hood: sash(0.52, { hood: true, cloth: 1 }),
  arch: sash(0.6, { arch: true, cloth: 1 }),
  sash: sash(0.13, { cloth: 1 }),
  sash2: sash(0.13, { cloth: 2 }),
  thin: sash(0.13, { cloth: 3 }),
  thinArch: sash(0.6, { arch: true, cloth: 3 }),
  wide(b, w, h) {
    // one wide pane under a leaded light
    sash(0.13, { upper: 0.3 })(b, w, h);
    for (let i = 1; i < 6; i++) b.own('#54514b', 0.13 + (i * (w - 0.26)) / 6, 0.2, 0.018, h * 0.24);
    b.c.fillStyle = 'rgba(224,214,196,0.62)';
    b.c.fillRect(0.2, h * 0.42, 0.26, h * 0.46);
    b.c.fillRect(w - 0.46, h * 0.42, 0.26, h * 0.46);
  },
  oval(b, w, h) {
    b.wall(0.97, 0, 0, w, h);
    b.both('#222', GLASS, (c) => {
      c.beginPath();
      c.ellipse(w / 2, h / 2, w * 0.36, h * 0.38, 0, 0, Math.PI * 2);
      c.fill();
    });
  },
  picture(b, w, h) {
    // one big light between two of small panes
    b.wall(0.97, 0, 0, w, h);
    b.shade(0.55, 0.07, 0.07, w - 0.14, h - 0.17);
    b.wall(0.95, 0.09, 0.09, w - 0.18, h - 0.2);
    const side = 0.48;
    b.glass(0.14 + side, 0.14, w - 0.28 - side * 2, h - 0.3, 3);
    for (const x of [0.13, w - 0.13 - side + 0.05]) for (let j = 0; j < 4; j++) for (let i = 0; i < 2; i++) b.glass(x + i * 0.21, 0.14 + (j * (h - 0.3)) / 4, 0.19, (h - 0.3) / 4 - 0.03, 1);
    b.fade(0.5, 0, 0.09, 0.09, w - 0.18, 0.2);
    b.wall(1, 0, h - 0.11, w, 0.07);
    b.shade(0.4, 0, h - 0.04, w, 0.04);
  },
  steel(b, w, h) {
    b.shade(0.5, 0, 0, w, h);
    b.wall(0.9, 0.04, 0.04, w - 0.08, h - 0.12);
    const [nx, ny] = [4, 4];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) b.glass(0.07 + (i * (w - 0.14)) / nx, 0.07 + (j * (h - 0.18)) / ny, (w - 0.14) / nx - 0.03, (h - 0.18) / ny - 0.03, i === 0 || i === nx - 1 ? 3 : 0);
    b.fade(0.5, 0, 0.04, 0.04, w - 0.08, 0.2);
    b.wall(1, 0, h - 0.08, w, 0.06);
  },
  fan(b, w, h) {
    // three lights under round heads, twisted columns between
    b.wall(0.96, 0, 0, w, h);
    const each = w / 3;
    for (let i = 0; i < 3; i++) {
      const x = i * each + 0.09;
      const ww = each - 0.18;
      const shape = (c: C2) => {
        c.beginPath();
        c.moveTo(x, h - 0.14);
        c.lineTo(x, ww / 2 + 0.14);
        c.arc(x + ww / 2, ww / 2 + 0.14, ww / 2, Math.PI, 0);
        c.lineTo(x + ww, h - 0.14);
        c.closePath();
        c.fill();
      };
      b.c.save();
      b.m.save();
      for (const c of [b.c, b.m]) {
        shape(c);
        c.clip();
      }
      b.glass(x, 0.1, ww, h - 0.24, i === 1 ? 3 : 1);
      b.wall(0.92, x, h * 0.38, ww, 0.045);
      b.wall(0.92, x + ww / 2 - 0.02, 0.1, 0.04, h * 0.3);
      b.fade(0.6, 0, x, 0.1, ww, 0.5);
      b.c.restore();
      b.m.restore();
      if (i) for (let j = 0; j < 12; j++) b.shade(j % 2 ? 0.25 : 0.05, i * each - 0.05, 0.5 + j * 0.12, 0.1, 0.1);
    }
    b.wall(1, 0, h - 0.12, w, 0.07);
    b.shade(0.4, 0, h - 0.05, w, 0.05);
  },
  round(b, w, h) {
    b.wall(0.96, 0, 0, w, h);
    const ww = w - 0.24;
    b.c.save();
    b.m.save();
    for (const c of [b.c, b.m]) {
      c.beginPath();
      c.moveTo(0.12, h - 0.12);
      c.lineTo(0.12, ww / 2 + 0.12);
      c.arc(w / 2, ww / 2 + 0.12, ww / 2, Math.PI, 0);
      c.lineTo(w - 0.12, h - 0.12);
      c.closePath();
      c.fill();
      c.clip();
    }
    b.glass(0.12, 0.1, ww, h, 1);
    for (let j = 1; j < 4; j++) b.wall(0.93, 0.12, 0.1 + (j * (h - 0.2)) / 4, ww, 0.035);
    b.wall(0.93, w / 2 - 0.018, 0.1, 0.036, h);
    b.fade(0.55, 0, 0.12, 0.1, ww, 0.4);
    b.c.restore();
    b.m.restore();
    b.wall(1, 0, h - 0.11, w, 0.07);
    b.shade(0.35, 0, h - 0.04, w, 0.04);
  },
  slider(b, w, h) {
    b.shade(0.5, 0, 0, w, h);
    b.wall(0.86, 0.02, 0.02, w - 0.04, h - 0.05);
    for (let i = 0; i < 2; i++) b.glass(0.07 + i * (w / 2 - 0.03), 0.07, w / 2 - 0.09, h - 0.15, i ? 2 : 0);
    b.fade(0.45, 0, 0.02, 0.02, w - 0.04, 0.16);
  },
  plate(b, w, h) {
    b.shade(0.5, 0, 0, w, h);
    b.wall(0.88, 0.02, 0.02, w - 0.04, h - 0.05);
    b.glass(0.07, 0.07, w * 0.64, h - 0.15, 1);
    b.glass(0.12 + w * 0.64, 0.07, w * 0.36 - 0.19, h * 0.6, 0);
    b.glass(0.12 + w * 0.64, 0.12 + h * 0.6, w * 0.36 - 0.19, h * 0.4 - 0.2, 0);
    b.fade(0.45, 0, 0.02, 0.02, w - 0.04, 0.2);
  },
  bath(b, w, h) {
    b.wall(0.95, 0, 0, w, h);
    b.glass(0.09, 0.08, w - 0.18, h - 0.2, 3, 1.5);
    b.shade(0.35, 0.09, h * 0.46, w - 0.18, 0.03);
    b.wall(1, 0, h - 0.1, w, 0.06);
  },
  tall(b, w, h) {
    b.wall(0.6, 0, 0, w, h);
    b.glass(0.05, 0.05, w - 0.1, h - 0.1, 1, 1.1);
    b.wall(0.7, 0.05, h * 0.3, w - 0.1, 0.04);
    b.fade(0.5, 0, 0.05, 0.05, w - 0.1, 0.25);
  },
  double(b, w, h) {
    b.own('#efe9dc', 0, 0, w, h);
    b.c.strokeStyle = 'rgba(0,0,0,0.3)';
    b.c.lineWidth = 0.02;
    b.c.strokeRect(0.06, 0.06, w - 0.12, h - 0.06);
    b.glass(0.14, 0.14, w - 0.28, 0.42, 0);
    b.wall(0.96, 0.14, 0.62, w - 0.28, h - 0.62);
    b.shade(0.55, w / 2 - 0.012, 0.62, 0.024, h - 0.62);
    for (const x of [0.2, w / 2 + 0.06]) {
      const ww = w / 2 - 0.26;
      b.shade(0.35, x - 0.015, 0.72, ww + 0.03, 1.12);
      b.glass(x, 0.735, ww, 1.09, 3);
      for (const [y, hh] of [[2, 0.3], [2.38, 0.46]]) {
        b.shade(0.38, x, y, ww, hh);
        b.wall(0.92, x + 0.03, y + 0.035, ww - 0.06, hh - 0.06);
      }
    }
    b.own('#c9a94e', w / 2 - 0.1, 1.92, 0.05, 0.05);
    b.fade(0.4, 0, 0.14, 0.14, w - 0.28, 0.24);
  },
  glazed(b, w, h) {
    b.own('#efe9dc', 0, 0, w, h);
    b.wall(0.95, 0.1, 0.1, w - 0.2, h - 0.1);
    b.glass(0.24, 0.26, w - 0.48, 1.55, 3);
    b.shade(0.35, 0.24, 1.98, w - 0.48, 0.38);
    b.wall(0.9, 0.27, 2.01, w - 0.54, 0.32);
    b.own('#c9a94e', w - 0.22, 1.42, 0.05, 0.12);
    b.fade(0.45, 0, 0.1, 0.1, w - 0.2, 0.24);
  },
  porch(b, w, h) {
    // a way in, set back between two columns, steps going up into the dark
    b.wall(0.97, 0, 0, w, h);
    b.shade(0.35, 0.16, 0.36, w - 0.32, 0.03);
    b.own('#2c2823', 0.2, 0.4, w - 0.4, h - 0.4);
    b.own('#5e4636', 0.5, 0.75, w - 1, 1.5);
    b.glass(0.6, 0.86, w - 1.2, 0.72, 3);
    for (let i = 0; i < 4; i++) {
      const y = h - 0.47 + i * 0.12;
      b.own(`rgb(${120 + i * 18},${114 + i * 18},${104 + i * 17})`, 0.3 - i * 0.03, y, w - 0.6 + i * 0.06, 0.12);
      b.shade(0.3, 0.3 - i * 0.03, y + 0.09, w - 0.6 + i * 0.06, 0.03);
    }
    b.fade(0.8, 0.1, 0.2, 0.4, w - 0.4, 0.9);
    for (const x of [0.03, w - 0.19]) {
      b.wall(1, x, 0.36, 0.16, h - 0.36);
      b.fade(0.3, 0, x, 0.36, 0.06, h - 0.36, true);
      b.wall(1, x - 0.02, 0.36, 0.2, 0.09);
      b.wall(1, x - 0.02, h - 0.2, 0.2, 0.2);
    }
    b.wall(1, 0, 0, w, 0.12);
    b.shade(0.35, 0, 0.12, w, 0.05);
  },
  tunnel(b, w, h) {
    // the Sunset's way in: an arch, an iron gate, stairs behind it in the dark
    b.wall(0.97, 0, 0, w, h);
    const ww = w - 0.26;
    b.c.save();
    b.m.save();
    for (const c of [b.c, b.m]) {
      c.beginPath();
      c.moveTo(0.13, h);
      c.lineTo(0.13, ww / 2 + 0.12);
      c.arc(w / 2, ww / 2 + 0.12, ww / 2, Math.PI, 0);
      c.lineTo(w - 0.13, h);
      c.closePath();
      c.fill();
      c.clip();
    }
    b.own('#26231f', 0.13, 0, ww, h);
    for (let i = 0; i < 6; i++) b.own(`rgb(${70 + i * 12},${66 + i * 11},${58 + i * 10})`, 0.13, h - 0.9 + i * 0.15, ww, 0.07);
    b.own('#151515', 0.13, 0.95, ww, 0.035);
    for (let i = 0; i < 9; i++) b.own('#151515', 0.13 + (i * ww) / 8.4, 0.1, 0.022, h);
    b.own('#151515', 0.13, h - 0.5, ww, 0.03);
    b.fade(0.6, 0, 0.13, 0, ww, 0.9);
    b.c.restore();
    b.m.restore();
  },
  modern(b, w, h) {
    b.own('#3a3c3d', 0, 0, w, h);
    b.wall(0.92, 0.07, 0.07, w - 0.32, h - 0.07);
    b.glass(w - 0.22, 0.07, 0.16, h - 0.1, 3);
    b.own('#b9bcbd', w - 0.36, h * 0.38, 0.035, 0.7);
    b.fade(0.45, 0, 0.07, 0.07, w - 0.14, 0.22);
  },
  iron(b, w, h) {
    // an apartment house's door: glass behind wrought iron, a light over it
    b.own('#d9cfb8', 0, 0, w, h);
    b.glass(0.12, 0.12, w - 0.24, h - 0.12, 0, 1.1);
    b.c.fillStyle = 'rgba(255,205,130,0.28)';
    b.c.fillRect(0.12, 0.12, w - 0.24, h);
    for (let i = 0; i < 11; i++) b.own('#1c1c1c', 0.12 + (i * (w - 0.26)) / 10, 0.12, 0.022, h);
    for (const y of [0.12, 0.6, h * 0.62, h - 0.2]) b.own('#1c1c1c', 0.12, y, w - 0.24, 0.045);
    b.own('#1c1c1c', w / 2 - 0.03, 0.6, 0.06, h);
    b.own('#c9a94e', w / 2 + 0.06, h * 0.56, 0.04, 0.2);
  },
  garage: garage('solid'),
  garageLit: garage('glazed'),
  garageBoards: garage('boards'),
  garageFlush: garage('flush'),
  dock(b, w, h) {
    b.own('#4a4e50', 0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      b.wall(0.9, 0.12, 0.12 + (i * (h - 0.12)) / 26, w - 0.24, (h - 0.12) / 26);
      b.shade(0.35, 0.12, 0.12 + (i * (h - 0.12)) / 26, w - 0.24, 0.025);
    }
    b.fade(0.5, 0, 0.12, 0.12, w - 0.24, 0.4);
  },
  cafe: front(2, (b, x, y, w, h, r) => {
    warm(b, x, y, w, h);
    b.c.fillStyle = 'rgba(60,38,22,0.75)';
    b.c.fillRect(x, y + h * 0.62, w, 0.1);
    b.c.fillStyle = 'rgba(30,20,14,0.75)';
    for (let i = 0; i < 3; i++) {
      const cx = x + (i + 0.5) * (w / 3);
      b.c.beginPath();
      b.c.arc(cx, y + h * 0.42, 0.11, 0, Math.PI * 2);
      b.c.fill();
      b.c.fillRect(cx - 0.15, y + h * 0.48, 0.3, 0.5);
    }
    dots(b, x, y + 0.7, w, 0.16, r, ['rgba(255,236,190,0.95)'], 4, 0.055);
  }, 61),
  market: front(1, (b, x, y, w, h, r) => {
    warm(b, x, y, w, h, 0.4);
    for (let j = 0; j < 4; j++) dots(b, x, y + h * (0.45 + 0.13 * j), w, 0.13, r, [['#d8452e', '#e08b2a'], ['#e3b52f', '#8fae3c'], ['#5a8f3a', '#c8412c'], ['#e08b2a', '#7fa63a']][j], 42, 0.05);
  }, 62),
  books: front(0, (b, x, y, w, h, r) => {
    warm(b, x, y, w, h, 0.3);
    const cols = ['#a33b30', '#2f5f86', '#d9b04a', '#3f7a58', '#e6dfcb', '#6b3f63', '#c87a3a', '#39424a'];
    for (let j = 0; j < 5; j++) {
      let q = x;
      while (q < x + w) {
        const t = 0.03 + 0.05 * r();
        b.c.fillStyle = cols[Math.floor(r() * cols.length)];
        b.c.fillRect(q, y + h * (0.27 + j * 0.15) + 0.06 * r(), t, h * 0.12);
        q += t + 0.006;
      }
      b.c.fillStyle = 'rgba(50,34,22,0.9)';
      b.c.fillRect(x, y + h * (0.27 + j * 0.15) + h * 0.125, w, 0.03);
    }
  }, 63),
  plain: front(1, (b, x, y, w, h, r) => {
    warm(b, x, y, w, h, 0.2);
    // a couple of figures in the window
    b.c.fillStyle = 'rgba(220,214,202,0.7)';
    for (let i = 0; i < 2; i++) {
      const cx = x + w * (0.3 + 0.42 * i);
      b.c.beginPath();
      b.c.arc(cx, y + h * 0.4, 0.09, 0, Math.PI * 2);
      b.c.fill();
      b.c.fillStyle = ['#a8413a', '#3c5f7d', '#c9b98c', '#40584a'][Math.floor(r() * 4)];
      b.c.fillRect(cx - 0.15, y + h * 0.45, 0.3, 0.55);
      b.c.fillRect(cx - 0.1, y + h * 0.45 + 0.55, 0.2, 0.55);
      b.c.fillStyle = 'rgba(220,214,202,0.7)';
    }
  }, 64),
  bar: front(0, (b, x, y, w, h, r) => {
    b.c.fillStyle = 'rgba(28,18,22,0.6)';
    b.c.fillRect(x, y, w, h);
    b.c.strokeStyle = r() < 0.5 ? '#ff5a4a' : '#4ad0ff';
    b.c.lineWidth = 0.035;
    b.c.strokeRect(x + w * 0.2, y + h * 0.4, w * 0.6, h * 0.14);
    dots(b, x, y + h * 0.7, w, 0.1, r, ['#ffcf7a', '#8fe0a0', '#ff8f6a'], 9, 0.03);
  }, 65),
  shut(b, w, h) {
    // rolled down, and written on
    b.wall(0.95, 0, 0, w, h);
    b.own('#8f9496', 0.12, 0.12, w - 0.24, h - 0.12);
    for (let i = 0; i < 24; i++) b.shade(i % 2 ? 0.22 : -0.1, 0.12, 0.12 + (i * (h - 0.12)) / 24, w - 0.24, (h - 0.12) / 48);
    const r = rng(66);
    for (const col of ['#2a5fa8', '#d9502e', '#e8e4da', '#1d1d1f']) {
      b.c.strokeStyle = col;
      b.c.lineWidth = 0.05 + 0.05 * r();
      b.c.beginPath();
      let [x, y] = [0.4 + r() * 1.4, 1 + r() * 1.2];
      b.c.moveTo(x, y);
      for (let i = 0; i < 6; i++) {
        const [nx, ny] = [x + 0.15 + 0.35 * r(), 0.9 + r() * 1.5];
        b.c.quadraticCurveTo(x + 0.3 * r(), y + 0.6 * (r() - 0.5), nx, ny);
        [x, y] = [nx, ny];
      }
      b.c.stroke();
    }
  },
  import: front(1, (b, x, y, w, h, r) => {
    // a window full of everything, lanterns along the top
    warm(b, x, y, w, h, 0.42);
    dots(b, x, y + h * 0.4, w, h * 0.55, r, ['#c4281e', '#d9a62a', '#2f7d5a', '#e9dfc4', '#2d5d8c', '#8b1f1c'], 90, 0.055);
    for (let i = 0; i < 3; i++) {
      const cx = x + (i + 0.5) * (w / 3);
      b.c.fillStyle = '#d42a1c';
      b.c.beginPath();
      b.c.ellipse(cx, y + 0.85, 0.13, 0.11, 0, 0, Math.PI * 2);
      b.c.fill();
      b.c.fillStyle = '#e8b83a';
      b.c.fillRect(cx - 0.05, y + 0.72, 0.1, 0.03);
      b.c.fillRect(cx - 0.05, y + 0.95, 0.1, 0.03);
    }
  }, 67),
  s_cafe: sign('COFFEE', SERIF),
  s_market: sign('MARKET · PRODUCE', SANS),
  s_books: sign('BOOKS', SERIF),
  s_taqueria: sign('TAQUERIA', NARROW, '#1f7a4c', '#ffe9a8'),
  s_laundry: sign('LAUNDROMAT', SANS, '#e9ecee', '#1f4f8c'),
  s_bakery: sign('Bakery', SCRIPT),
  s_flowers: sign('Flowers', SCRIPT),
  s_pizza: sign('PIZZA', NARROW, '#a82a20', '#fff3d8'),
  s_noodles: sign('NOODLE HOUSE  麵', SANS),
  s_records: sign('RECORDS', NARROW),
  s_hardware: sign('HARDWARE', SANS, '#d9a324', '#22201c'),
  s_gallery: sign('GALLERY', SERIF, '#f1eee6', '#26282a'),
  s_tea: sign('茶 TEA 茶', HAN),
  s_dimsum: sign('點心 DIM SUM', HAN, '#a8221b', '#ffd97a'),
  s_herbs: sign('中藥 HERBS', HAN, '#1f5f43', '#ffe49a'),
  s_jewel: sign('珠寶 JEWELRY', HAN, '#8f1a16', '#ffd36a'),
  b_open: hung2(['OPEN'], NARROW, '#fff1cf'),
  b_hotel: hung2(['H', 'O', 'T', 'E', 'L'], NARROW, '#fff1cf', '#8c241d'),
  b_tea: hung2(['茶', '樓'], HAN, '#ffdf8a'),
  b_food: hung2(['F', 'O', 'O', 'D'], NARROW, '#fff1cf'),
  b_parking: hung2(['P'], SANS, '#ffffff', '#1f5fa8'),
  sunburst(b, w, h) {
    b.wall(0.86, 0, 0, w, h);
    for (let i = 0; i < 13; i++) {
      const a = Math.PI + (i * Math.PI) / 12;
      b.both(i % 2 ? '#fff' : '#c9c9c9', TINTED, (c) => {
        c.beginPath();
        c.moveTo(w / 2, h);
        c.lineTo(w / 2 + Math.cos(a - 0.11) * w, h + Math.sin(a - 0.11) * w);
        c.lineTo(w / 2 + Math.cos(a + 0.11) * w, h + Math.sin(a + 0.11) * w);
        c.fill();
      });
    }
    b.both('#fff', TINTED, (c) => {
      c.beginPath();
      c.arc(w / 2, h, 0.28, Math.PI, 0);
      c.fill();
    });
  },
  vent(b, w, h) {
    b.wall(0.97, 0, 0, w, h);
    for (let i = 0; i < 6; i++) b.shade(0.5, 0.08, 0.08 + i * 0.077, w - 0.16, 0.04);
  },
  mural(b, w, h) {
    // the bay, as somebody saw it on the side of a wall
    const g = b.c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#f2a33c');
    g.addColorStop(0.5, '#e8604a');
    g.addColorStop(1, '#6b2f6e');
    b.own('#e8604a', 0, 0, w, h);
    b.c.fillStyle = g;
    b.c.fillRect(0, 0, w, h);
    b.c.fillStyle = '#ffe27a';
    b.c.beginPath();
    b.c.arc(w * 0.62, h * 0.36, 0.7, 0, Math.PI * 2);
    b.c.fill();
    for (const [y, col, a] of [[0.55, '#24506e', 0.22], [0.68, '#1f7a7a', 0.3], [0.8, '#133a52', 0.2]] as const) {
      b.c.fillStyle = col;
      b.c.beginPath();
      b.c.moveTo(0, h);
      for (let i = 0; i <= 24; i++) b.c.lineTo((i * w) / 24, h * y + Math.sin(i * a * 3 + y * 9) * 0.25);
      b.c.lineTo(w, h);
      b.c.fill();
    }
  },
  mural2(b, w, h) {
    b.own('#174a5c', 0, 0, w, h);
    const r = rng(68);
    const cols = ['#e8b23a', '#d8452e', '#f3e6c8', '#3f8f7a', '#e57f9a', '#2c6fae'];
    for (let i = 0; i < 26; i++) {
      const [x, y, q] = [r() * w, r() * h, 0.25 + 0.6 * r()];
      for (let k = 0; k < 3; k++) {
        b.c.fillStyle = cols[Math.floor(r() * cols.length)];
        b.c.beginPath();
        for (let a = 0; a < 6; a++) b.c.ellipse(x + Math.cos(a * 1.05) * q * (0.6 - k * 0.2), y + Math.sin(a * 1.05) * q * (0.6 - k * 0.2), q * 0.34, q * 0.2, a * 1.05, 0, Math.PI * 2);
        b.c.fill();
      }
    }
  },
  clock(b, w, h) {
    b.wall(1, 0, 0, w, h);
    b.both('#f7f4ea', OWN, (c) => {
      c.beginPath();
      c.arc(w / 2, h / 2, w * 0.47, 0, Math.PI * 2);
      c.fill();
    });
    b.both('#24262a', OWN, (c) => {
      c.lineWidth = 0.05;
      c.beginPath();
      c.arc(w / 2, h / 2, w * 0.45, 0, Math.PI * 2);
      c.stroke();
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        c.beginPath();
        c.moveTo(w / 2 + Math.cos(a) * w * 0.34, h / 2 + Math.sin(a) * w * 0.34);
        c.lineTo(w / 2 + Math.cos(a) * w * 0.42, h / 2 + Math.sin(a) * w * 0.42);
        c.stroke();
      }
      c.lineWidth = 0.075;
      c.beginPath();
      c.moveTo(w * 0.32, h * 0.4);
      c.lineTo(w / 2, h / 2);
      c.lineTo(w * 0.64, h * 0.2);
      c.stroke();
    });
  },
};

/* --- Ironwork -------------------------------------------------------------------------------------- */

const IRONWORK: Record<Iron, (c: C2, w: number, h: number) => void> = {
  rail(c, w, h) {
    for (let i = 0; i < 10; i++) c.fillRect((i + 0.25) * (w / 10), 0, 0.028, h);
    c.fillRect(0, 0, w, 0.06);
    c.fillRect(0, h * 0.2, w, 0.03);
    c.fillRect(0, h - 0.08, w, 0.04);
  },
  ladder(c, w, h) {
    c.fillRect(0, 0, 0.05, h);
    c.fillRect(w - 0.05, 0, 0.05, h);
    c.fillRect(0, 0.1, w, 0.07);
    c.fillRect(0, h / 2 + 0.1, w, 0.07);
  },
  gate(c, w, h) {
    for (let i = 0; i < 9; i++) c.fillRect((i * w) / 8.6, 0.1, 0.025, h);
    for (const y of [0.1, 0.5, h - 0.2]) c.fillRect(0, y, w, 0.04);
  },
  mesh(c, w, h) {
    c.lineWidth = 0.02;
    for (let i = -8; i < 16; i++) {
      c.beginPath();
      c.moveTo((i * w) / 8, 0);
      c.lineTo((i * w) / 8 + h, h);
      c.moveTo((i * w) / 8, 0);
      c.lineTo((i * w) / 8 - h, h);
      c.stroke();
    }
    c.fillRect(0, 0, 0.05, h);
    c.fillRect(0, 0, w, 0.04);
  },
  lattice(c, w, h) {
    c.lineWidth = 0.11;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(w, h);
    c.moveTo(w, 0);
    c.lineTo(0, h);
    c.stroke();
    c.fillRect(0, 0, w, 0.09);
    c.fillRect(0, h - 0.09, w, 0.09);
    c.fillRect(0, 0, 0.07, h);
    c.fillRect(w - 0.07, 0, 0.07, h);
  },
  net(c, w, h) {
    for (let i = 0; i < 6; i++) {
      c.fillRect((i * w) / 6, 0, 0.012, h);
      c.fillRect(0, (i * h) / 6, w, 0.012);
    }
  },
};

/* --- The materials ----------------------------------------------------------------------------------- */

export type BayLook = {
  walls: THREE.MeshStandardMaterial;
  kit: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial;
  /** paint on the streets, and the tracks in them: the walls' own, laid over the road */
  marks: THREE.MeshStandardMaterial;
  /** the painting still to do, a layer at a time; nothing should wear these till it's done */
  steps: (() => void)[];
  /** how much of the windows' light shows: 0 by day, 1 at night */
  night(amount: number): void;
  dispose(): void;
};

/** What the walls and the kit do with their picture: the paint goes on what
    takes it; the rest is itself; and glass is dark, reflects, has a blind
    down here and there, and after dark is lit where it's lit */
function glaze(material: THREE.MeshStandardMaterial, uniforms: { uNight: { value: number }; uWalls?: { value: THREE.Texture }; uShare?: { value: Float32Array } }, modules: boolean, key: string) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 tint;\nattribute vec4 kind;\nvarying vec4 vTint;\nvarying vec2 vPart;\nflat varying vec2 vKind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint = tint;\nvPart = uv;\nvKind = floor(kind.xy + 0.5);');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vTint;
        varying vec2 vPart;
        flat varying vec2 vKind;
        uniform float uNight;
        ${modules ? `precision mediump sampler2DArray;\nuniform sampler2DArray uWalls;\nuniform float uShare[${LAYERS.length}];` : ''}
        float bHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`,
      )
      .replace(
        '#include <map_fragment>',
        `${modules ? 'vec4 bPic = texture(uWalls, vec3(vPart, floor(vKind.x + 0.5)));' : 'vec4 bPic = texture2D(map, vPart);'}
        float bGlass = 1.0 - smoothstep(0.02, 0.48, bPic.a);
        float bPaint = smoothstep(0.52, 0.98, bPic.a);
        vec3 bBody = pow(vTint.rgb, vec3(2.2));
        float bLit = vTint.a;
        vec3 bPane = bPic.rgb;
        ${
          modules
            ? `vec2 bCell = floor(vPart);
        float bA = bHash(bCell + vKind.y);
        float bB = bHash(bCell + vKind.y + 5.7);
        // no two rooms the same: some darker, a blind part of the way down some
        bPane *= 0.72 + 0.6 * bA;
        float bBlind = step(0.62, bB) * step(1.0 - (0.18 + 0.5 * bA), fract(vPart.y));
        bPane = mix(bPane, vec3(0.42, 0.39, 0.33), 0.55 * bBlind);
        bLit *= step(bHash(bCell + vKind.y + 11.3), 0.4) * (0.5 + 0.5 * bA);`
            : ''
        }
        diffuseColor.rgb = mix(mix(bPic.rgb, bPic.rgb * bBody, bPaint), bPane, bGlass);`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.06, bGlass);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * (1.0 - bGlass);')
      // (the scene's sky is dimmed for walls: a window shows it as bright as it is)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )\n  radiance *= 1.0 + bGlass * ${modules ? '5.0' : '3.4'} * (1.0 - 0.8 * uNight);\n#endif`)
      .replace(
        '#include <emissivemap_fragment>',
        `vec3 bWarm = mix(vec3(1.0, 0.62, 0.3), vec3(1.0, 0.86, 0.66), bHash(vec2(vKind.y, 3.1)));
        float bShine = (dot(bPic.rgb, vec3(0.6)) + 0.45) * bGlass * bLit;
        ${
          modules
            ? `// far off a window's smaller than a pixel: a few rooms together, some lit; further still, a floor or two
        float bWide = max(fwidth(vPart.x), fwidth(vPart.y));
        if (bWide > 0.3) {
          float bGroup = mix(0.42, step(0.58, bHash(floor(vPart / vec2(2.0, 1.0)) + vKind.y + 2.9)), 1.0 - smoothstep(1.0, 2.6, bWide));
          float bBlock = mix(0.42, step(0.52, bHash(floor(vPart / vec2(7.0, 5.0)) + vKind.y + 8.1)), 1.0 - smoothstep(3.0, 8.0, bWide));
          bShine = mix(bShine, uShare[int(vKind.x + 0.5)] * vTint.a * (0.45 * bGroup + 0.4 * bBlock) * 1.5, smoothstep(0.3, 0.9, bWide));
        }`
            : ''
        }
        totalEmissiveRadiance += bWarm * bShine * uNight * 0.8;
        ${modules ? '' : 'totalEmissiveRadiance += bPic.rgb * (1.0 - bGlass) * (1.0 - bPaint) * step(0.55, vTint.a) * uNight * 0.7;'}`,
      );
  };
  material.customProgramCacheKey = () => key;
}

function canvasPair(size: number): [HTMLCanvasElement, C2, HTMLCanvasElement, C2] {
  const make = (): [HTMLCanvasElement, C2] => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    return [canvas, canvas.getContext('2d', { willReadFrequently: true })!];
  };
  return [...make(), ...make()];
}

export function makeBayLook(aniso: number, modern: boolean, detail: boolean): BayLook {
  const size = detail ? 512 : 256;
  const steps: (() => void)[] = [];
  const uNight = { value: 0 };

  const array = (data: Uint8Array, side: number, depth: number) => {
    const t = new THREE.DataArrayTexture(data, side, side, depth);
    t.format = THREE.RGBAFormat;
    t.type = THREE.UnsignedByteType;
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = aniso;
    return t;
  };
  /** colour and mask into a texture's rows, the bottom one first */
  const store = (c: C2, m: C2 | null, side: number, into: Uint8Array, at: number) => {
    const a = c.getImageData(0, 0, side, side).data;
    const b = m?.getImageData(0, 0, side, side).data;
    for (let y = 0; y < side; y++) {
      let o = at + (side - 1 - y) * side * 4;
      let i = y * side * 4;
      for (let x = 0; x < side; x++, i += 4, o += 4) {
        into[o] = a[i];
        into[o + 1] = a[i + 1];
        into[o + 2] = a[i + 2];
        into[o + 3] = b ? b[i] : a[i + 3];
      }
    }
  };

  // the walls
  const wallData = new Uint8Array(size * size * 4 * LAYERS.length);
  // (how much of each is glass: far off, where a window's less than a pixel, that's how much of it shines)
  const uShare = { value: new Float32Array(LAYERS.length) };
  const wallTexture = array(wallData, size, LAYERS.length);
  const [, wc, , wm] = canvasPair(size);
  LAYERS.forEach(([name, wide, high], k) =>
    steps.push(() => {
      for (const c of [wc, wm]) c.setTransform(size / wide, 0, 0, size / high, 0, 0);
      const b = new Brush(wc, wm, size / wide);
      b.wall(0.95, 0, 0, wide, high);
      WALLS[name](b, wide, high);
      store(wc, wm, size, wallData, k * size * size * 4);
      let glass = 0;
      for (let i = k * size * size * 4 + 3, n = 0; n < size * size; n += 7, i += 28) if (wallData[i] < 64) glass += 7;
      uShare.value[k] = glass / (size * size);
    }),
  );

  // the kit
  const side = detail ? KIT_SIDE : KIT_SIDE / 2;
  const kitData = new Uint8Array(side * side * 4);
  const kitTexture = new THREE.DataTexture(kitData, side, side, THREE.RGBAFormat);
  kitTexture.colorSpace = THREE.SRGBColorSpace;
  kitTexture.magFilter = THREE.LinearFilter;
  kitTexture.minFilter = THREE.LinearMipmapLinearFilter;
  kitTexture.generateMipmaps = true;
  kitTexture.anisotropy = aniso;
  let kit: ReturnType<typeof canvasPair> | null = null;
  const names = Object.keys(PART) as Part[];
  for (let from = 0; from < names.length; from += 9)
    steps.push(() => {
      if (!kit) {
        kit = canvasPair(side);
        for (const c of [kit[1], kit[3]]) {
          c.fillStyle = '#fff';
          c.fillRect(0, 0, side, side);
        }
      }
      for (const name of names.slice(from, from + 9)) {
        const p = PART[name];
        const k = side / KIT_SIDE;
        const s = (p.w / p.wide) * k;
        for (const c of [kit[1], kit[3]]) {
          c.save();
          c.setTransform(s, 0, 0, (p.h / p.high) * k, p.x * k, p.y * k);
          c.beginPath();
          c.rect(0, 0, p.wide, p.high);
          c.clip();
        }
        PARTS[name](new Brush(kit[1], kit[3], s), p.wide, p.high);
        for (const c of [kit[1], kit[3]]) c.restore();
      }
    });
  steps.push(() => {
    store(kit![1], kit![3], side, kitData, 0);
    kit = null;
    kitTexture.needsUpdate = true;
  });

  // the ironwork
  const thin = detail ? 256 : 128;
  const ironData = new Uint8Array(thin * thin * 4 * IRONS.length);
  const ironTexture = array(ironData, thin, IRONS.length);
  steps.push(() => {
    const [, c] = canvasPair(thin);
    IRONS.forEach(([name, wide, high], k) => {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, thin, thin);
      c.setTransform(thin / wide, 0, 0, thin / high, 0, 0);
      c.fillStyle = c.strokeStyle = '#fff';
      IRONWORK[name](c, wide, high);
      store(c, null, thin, ironData, k * thin * thin * 4);
    });
    // (white all over, so nothing dark bleeds in at the edges)
    for (let i = 0; i < ironData.length; i += 4) ironData[i] = ironData[i + 1] = ironData[i + 2] = 255;
    ironTexture.needsUpdate = true;
    wallTexture.needsUpdate = true;
  });

  const walls = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  glaze(walls, { uNight, uWalls: { value: wallTexture }, uShare }, true, `bay-walls-${modern ? 1 : 0}`);
  const marks = new THREE.MeshStandardMaterial({ roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  glaze(marks, { uNight, uWalls: { value: wallTexture }, uShare }, true, `bay-walls-${modern ? 1 : 0}`);
  const kitMaterial = new THREE.MeshStandardMaterial({ map: kitTexture, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  glaze(kitMaterial, { uNight }, false, `bay-kit-${modern ? 1 : 0}`);
  const iron = new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide });
  iron.onBeforeCompile = (shader) => {
    shader.uniforms.uWalls = { value: ironTexture };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 tint;\nattribute vec4 kind;\nvarying vec4 vTint;\nvarying vec2 vPart;\nvarying float vKind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint = tint;\nvPart = uv;\nvKind = kind.x;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vTint;\nvarying vec2 vPart;\nvarying float vKind;\nprecision mediump sampler2DArray;\nuniform sampler2DArray uWalls;')
      .replace(
        '#include <map_fragment>',
        `float iCut = texture(uWalls, vec3(vPart, floor(vKind + 0.5))).a;
        // (far off, where a bar is less than a pixel, the whole of it thins instead of vanishing)
        if (iCut < 0.32) discard;
        diffuseColor.rgb = pow(vTint.rgb, vec3(2.2));`,
      );
  };
  iron.customProgramCacheKey = () => 'bay-iron';

  return {
    walls,
    kit: kitMaterial,
    iron,
    marks,
    steps,
    night(amount) {
      uNight.value = modern ? amount : 0;
    },
    dispose() {
      for (const m of [walls, kitMaterial, iron, marks]) m.dispose();
      for (const t of [wallTexture, kitTexture, ironTexture]) t.dispose();
    },
  };
}
