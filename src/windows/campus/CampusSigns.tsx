/* CampusSigns — the campus's signs and front doors, drawn: signs.ts says
   where each stands and what's on it; here every lettered face is painted
   once into one canvas (the atlas) and the lot is two meshes, the plain
   stone and metal coloured by vertex and the lettered faces over them.

   The lettering uses the fonts the machine has (a canvas drawn before a web
   font arrives comes out in the wrong one). */

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import {
  ATLAS_WIDTH,
  signGeometry,
  type Art,
  type Line,
  type Slot,
} from "./signs";

const SANS = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';
const RED = "#c41230";

type Ctx = CanvasRenderingContext2D;

/** Text set a letter at a time, so it can be tracked out; returns nothing,
    draws centred on (cx, baseline) */
function tracked(
  c: Ctx,
  text: string,
  cx: number,
  y: number,
  track: number,
  px: number,
) {
  const gap = track * px;
  const widths = [...text].map((ch) => c.measureText(ch).width);
  const total = widths.reduce((a, w) => a + w, 0) + gap * (text.length - 1);
  let x = cx - total / 2;
  c.textAlign = "left";
  [...text].forEach((ch, i) => {
    c.fillText(ch, x, y);
    x += widths[i] + gap;
  });
}

const widthOf = (c: Ctx, text: string, track: number, px: number) =>
  c.measureText(text).width + track * px * (text.length - 1);

const fontOf = (l: { font: "sans" | "serif"; bold?: boolean }, px: number) =>
  `${l.bold ? "700" : l.font === "serif" ? "400" : "500"} ${px}px ${l.font === "serif" ? SERIF : SANS}`;

/** A little unevenness, so stone isn't a flat fill */
function grain(c: Ctx, s: Slot, seed: number) {
  let n = seed;
  const rand = () => (n = (n * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < (s.w * s.h) / 90; i++) {
    c.fillStyle = rand() < 0.5 ? "rgba(0,0,0,0.07)" : "rgba(255,255,255,0.06)";
    c.fillRect(
      s.x + rand() * s.w,
      s.y + rand() * s.h,
      1 + rand() * 3,
      1 + rand() * 2,
    );
  }
}

/** The university's seal, near enough: a ringed disc with the name round it */
function seal(c: Ctx, cx: number, cy: number, r: number, ink: string) {
  c.strokeStyle = ink;
  c.fillStyle = ink;
  c.lineWidth = Math.max(1.5, r * 0.05);
  for (const k of [1, 0.7]) {
    c.beginPath();
    c.arc(cx, cy, r * k, 0, Math.PI * 2);
    c.stroke();
  }
  const words = "CARNEGIE MELLON UNIVERSITY · PITTSBURGH PENNSYLVANIA · ";
  const px = r * 0.17;
  c.font = `600 ${px}px ${SANS}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  [...words].forEach((ch, i) => {
    const a = (i / words.length) * Math.PI * 2 - Math.PI / 2;
    c.save();
    c.translate(cx + Math.cos(a) * r * 0.85, cy + Math.sin(a) * r * 0.85);
    c.rotate(a + Math.PI / 2);
    c.fillText(ch, 0, 0);
    c.restore();
  });
  // the thistle in the middle, as a few strokes
  c.lineWidth = Math.max(1.5, r * 0.06);
  for (let k = -2; k <= 2; k++) {
    c.beginPath();
    c.moveTo(cx, cy + r * 0.38);
    c.lineTo(cx + k * r * 0.17, cy - r * 0.4 + Math.abs(k) * r * 0.08);
    c.stroke();
  }
  c.beginPath();
  c.arc(cx, cy + r * 0.2, r * 0.2, 0, Math.PI * 2);
  c.fill();
}

function letters(
  c: Ctx,
  s: Slot,
  art: Extract<Art, { kind: "letters" }>,
  seed: number,
) {
  c.fillStyle = art.ground;
  c.fillRect(s.x, s.y, s.w, s.h);
  if (art.grain) grain(c, s, seed);
  const pad = s.h * 0.16;
  let left = s.x + pad;
  if (art.seal) {
    const r = s.h * 0.34;
    seal(c, left + r, s.y + s.h / 2, r, art.ink);
    left += r * 2 + pad;
  }
  const room = s.x + s.w - pad - left;
  // each line as tall as asked, unless it's too long: then all shrink together
  let scale = 1;
  const sized = (l: Line) => (l.size * s.h * scale) / 0.72;
  for (const l of art.lines) {
    c.font = fontOf(l, sized(l));
    scale = Math.min(scale, room / widthOf(c, l.text, l.track ?? 0, sized(l)));
  }
  const gap = s.h * 0.09 * scale;
  const heights = art.lines.map((l) => l.size * s.h * scale);
  const block =
    heights.reduce((a, h) => a + h, 0) + gap * (art.lines.length - 1);
  let y = s.y + (s.h - block) / 2;
  c.textBaseline = "alphabetic";
  art.lines.forEach((l, i) => {
    const px = sized(l);
    c.font = fontOf(l, px);
    y += heights[i];
    const cx = left + room / 2;
    const off = Math.max(1, px * 0.035);
    // cut in: lit along the lower edge; raised: a shadow under it
    c.fillStyle = art.cut ? "rgba(255,255,255,0.35)" : "rgba(0,0,0,0.45)";
    tracked(
      c,
      l.text,
      cx + (art.cut ? off * 0.6 : off),
      y + off,
      l.track ?? 0,
      px,
    );
    c.fillStyle = art.ink;
    tracked(c, l.text, cx, y, l.track ?? 0, px);
    y += gap;
  });
}

/** An arrow turned by eighths, clockwise from straight up */
function arrow(c: Ctx, cx: number, cy: number, size: number, turn: number) {
  c.save();
  c.translate(cx, cy);
  c.rotate((turn * Math.PI) / 4);
  c.lineWidth = size * 0.16;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.beginPath();
  c.moveTo(0, size * 0.42);
  c.lineTo(0, -size * 0.42);
  c.moveTo(-size * 0.3, -size * 0.1);
  c.lineTo(0, -size * 0.42);
  c.lineTo(size * 0.3, -size * 0.1);
  c.stroke();
  c.restore();
}

/** A label on one line, or two if it's long */
function wrap(c: Ctx, text: string, room: number): string[] {
  if (c.measureText(text).width <= room) return [text];
  const words = text.split(" ");
  let best: string[] = [text];
  let bestW = Infinity;
  for (let i = 1; i < words.length; i++) {
    const two = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    const w = Math.max(...two.map((t) => c.measureText(t).width));
    if (w < bestW) {
      bestW = w;
      best = two;
    }
  }
  return best;
}

function pylon(c: Ctx, s: Slot, art: Extract<Art, { kind: "pylon" }>) {
  c.fillStyle = "#2b2d30";
  c.fillRect(s.x, s.y, s.w, s.h);
  // the wordmark, on its red square
  const m = s.w * 0.1;
  const sq = s.w - m * 2;
  c.fillStyle = RED;
  c.fillRect(s.x + m, s.y + m, sq, sq);
  c.fillStyle = "#ffffff";
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  const px = sq * 0.2;
  c.font = `400 ${px}px ${SERIF}`;
  ["Carnegie", "Mellon", "University"].forEach((w, i) =>
    c.fillText(w, s.x + m + sq * 0.1, s.y + m + sq * 0.36 + i * px * 1.12),
  );
  // where things are
  const top = s.y + m * 2 + sq;
  const rowH = (s.y + s.h * 0.93 - top) / Math.max(1, art.rows.length);
  const size = Math.min(rowH * 0.62, s.w * 0.17);
  c.strokeStyle = "#ffffff";
  art.rows.forEach((row, i) => {
    const cy = top + rowH * (i + 0.5);
    if (i > 0) {
      c.fillStyle = "rgba(255,255,255,0.22)";
      c.fillRect(s.x + m, top + rowH * i, sq, 1);
    }
    arrow(c, s.x + m + size / 2, cy, size, row.turn);
    c.fillStyle = "#ffffff";
    let fpx = s.w * 0.088;
    c.font = `500 ${fpx}px ${SANS}`;
    const room = sq - size - m * 0.6;
    const lines = wrap(c, row.label, room);
    const widest = Math.max(...lines.map((t) => c.measureText(t).width));
    if (widest > room) {
      fpx *= room / widest;
      c.font = `500 ${fpx}px ${SANS}`;
    }
    c.textAlign = "left";
    c.textBaseline = "middle";
    lines.forEach((t, k) =>
      c.fillText(
        t,
        s.x + m + size + m * 0.6,
        cy + (k - (lines.length - 1) / 2) * fpx * 1.15,
      ),
    );
  });
}

function plaque(c: Ctx, s: Slot, art: Extract<Art, { kind: "plaque" }>) {
  const g = c.createLinearGradient(s.x, s.y, s.x + s.w, s.y + s.h);
  g.addColorStop(0, "#4d3d2b");
  g.addColorStop(1, "#3a2d20");
  c.fillStyle = g;
  c.fillRect(s.x, s.y, s.w, s.h);
  c.strokeStyle = "#c9a76c";
  c.lineWidth = Math.max(2, s.h * 0.018);
  c.strokeRect(
    s.x + s.h * 0.04,
    s.y + s.h * 0.04,
    s.w - s.h * 0.08,
    s.h - s.h * 0.08,
  );
  const gap = s.h * 0.035;
  const block =
    art.lines.reduce((a, l) => a + l.size * s.h + (l.rule ? gap * 1.6 : 0), 0) +
    gap * (art.lines.length - 1);
  let y = s.y + (s.h - block) / 2;
  c.fillStyle = "#e0c590";
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  for (const l of art.lines) {
    let px = (l.size * s.h) / 0.72;
    c.font = `600 ${px}px ${SERIF}`;
    const w = c.measureText(l.text).width;
    const room = s.w - s.h * 0.2;
    if (w > room) {
      px *= room / w;
      c.font = `600 ${px}px ${SERIF}`;
    }
    y += l.size * s.h;
    c.fillText(l.text, s.x + s.w / 2, y);
    y += gap;
    if (l.rule) {
      c.fillRect(
        s.x + s.w * 0.36,
        y + gap * 0.3,
        s.w * 0.28,
        Math.max(1, s.h * 0.006),
      );
      y += gap * 1.6;
    }
  }
}

function doors(c: Ctx, s: Slot, art: Extract<Art, { kind: "doors" }>) {
  c.fillStyle = art.frame;
  c.fillRect(s.x, s.y, s.w, s.h);
  const f = s.w * 0.035;
  const transom = s.h * 0.24;
  const pane = (x: number, y: number, w: number, h: number) => {
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, "#6f8493");
    g.addColorStop(0.35, "#3a464f");
    g.addColorStop(1, "#1f2529");
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
  };
  // the transom, in three lights; then the two leaves
  for (let i = 0; i < 3; i++)
    pane(
      s.x + f + (i * (s.w - f)) / 3,
      s.y + f,
      (s.w - f) / 3 - f,
      transom - f * 1.5,
    );
  const leaf = (s.w - f * 3) / 2;
  for (let i = 0; i < 2; i++) {
    const x = s.x + f + i * (leaf + f);
    pane(x, s.y + transom + f * 0.5, leaf, s.h - transom - f * 3.5);
    // the push bar and the kick plate
    c.fillStyle = "#9aa0a3";
    c.fillRect(
      x + leaf * 0.12,
      s.y + s.h * 0.66,
      leaf * 0.76,
      Math.max(2, s.h * 0.012),
    );
    c.fillStyle = art.frame;
    c.fillRect(x, s.y + s.h - f * 3.2, leaf, f * 3.2);
  }
}

function paint(
  canvas: HTMLCanvasElement,
  slots: Map<string, Slot>,
  arts: Map<string, Art>,
) {
  const c = canvas.getContext("2d");
  if (!c) return;
  c.fillStyle = "#808080";
  c.fillRect(0, 0, canvas.width, canvas.height);
  let seed = 7;
  for (const [key, s] of slots) {
    const art = arts.get(key)!;
    c.save();
    c.beginPath();
    c.rect(s.x - 1, s.y - 1, s.w + 2, s.h + 2);
    c.clip();
    if (art.kind === "letters") letters(c, s, art, (seed += 101));
    else if (art.kind === "pylon") pylon(c, s, art);
    else if (art.kind === "plaque") plaque(c, s, art);
    else doors(c, s, art);
    c.restore();
  }
}

export function CampusSigns() {
  const built = useMemo(() => {
    const g = signGeometry();
    const solid = new THREE.BufferGeometry();
    solid.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(g.solid.position, 3),
    );
    solid.setAttribute(
      "normal",
      new THREE.Float32BufferAttribute(g.solid.normal, 3),
    );
    const tint = new THREE.Color();
    const colours = new Float32Array(g.solid.colour.length * 3);
    g.solid.colour.forEach((hex, i) => tint.set(hex).toArray(colours, i * 3));
    solid.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    const lettered = new THREE.BufferGeometry();
    lettered.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(g.lettered.position, 3),
    );
    lettered.setAttribute(
      "normal",
      new THREE.Float32BufferAttribute(g.lettered.normal, 3),
    );
    lettered.setAttribute(
      "uv",
      new THREE.Float32BufferAttribute(g.lettered.uv, 2),
    );

    const canvas = document.createElement("canvas");
    canvas.width = ATLAS_WIDTH;
    canvas.height = g.height;
    const arts = new Map<string, Art>();
    g.faces.forEach((f, i) => arts.set(g.keys[i], f.art));
    paint(canvas, g.slots, arts);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const stone = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
    });
    const face = new THREE.MeshStandardMaterial({
      map,
      roughness: 0.62,
      metalness: 0.05,
    });
    return { solid, lettered, map, stone, face };
  }, []);
  useEffect(
    () => () => {
      built.solid.dispose();
      built.lettered.dispose();
      built.map.dispose();
      built.stone.dispose();
      built.face.dispose();
    },
    [built],
  );
  return (
    <>
      <mesh
        geometry={built.solid}
        material={built.stone}
        castShadow
        receiveShadow
      />
      <mesh geometry={built.lettered} material={built.face} receiveShadow />
    </>
  );
}
