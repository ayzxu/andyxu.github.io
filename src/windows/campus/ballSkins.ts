/* ballSkins — what the balls look like: a basketball's seams, a football's
   patches, a tennis ball's fuzz, each drawn onto a small canvas once. */

import * as THREE from 'three';
import type { BallKind } from './ballPhysics';

export function ballTexture(kind: BallKind): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  const W = 256;
  const H = 128;
  if (kind === 'basket') {
    g.fillStyle = '#d0622a';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(90,30,10,0.18)' : 'rgba(255,170,120,0.12)';
      g.fillRect(Math.random() * W, Math.random() * H, 1.2, 1.2);
    }
    g.strokeStyle = '#1b1410';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, H / 2);
    g.lineTo(W, H / 2);
    for (const x of [W / 4, (3 * W) / 4]) {
      g.moveTo(x, 0);
      g.lineTo(x, H);
    }
    g.stroke();
    // the two curved seams
    for (const off of [0, W / 2]) {
      g.beginPath();
      for (let y = 0; y <= H; y += 2) {
        const x = off + W / 4 + Math.sin((y / H) * Math.PI) * (W / 7) * (off ? -1 : 1);
        if (y) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
    }
  } else if (kind === 'soccer') {
    g.fillStyle = '#f4f4f0';
    g.fillRect(0, 0, W, H);
    // black patches where an icosahedron's corners are
    g.fillStyle = '#1c1c1e';
    const lat = Math.atan(0.5);
    const spots: [number, number][] = [
      [0, Math.PI / 2],
      [0, -Math.PI / 2],
    ];
    for (let k = 0; k < 5; k++) {
      spots.push([(k / 5) * Math.PI * 2, lat]);
      spots.push([((k + 0.5) / 5) * Math.PI * 2, -lat]);
    }
    for (const [lon, la] of spots) {
      const cy = H / 2 - (la / Math.PI) * H;
      const cx = (lon / (Math.PI * 2)) * W;
      const sx = 1 / Math.max(0.25, Math.cos(la));
      for (const wrapX of [-W, 0, W]) {
        g.beginPath();
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2 - Math.PI / 2;
          const x = cx + wrapX + Math.cos(a) * 13 * sx;
          const y = cy + Math.sin(a) * 13;
          if (k) g.lineTo(x, y);
          else g.moveTo(x, y);
        }
        g.closePath();
        g.fill();
      }
      if (Math.abs(la) > 1.4) g.fillRect(0, la > 0 ? 0 : H - 9, W, 9);
    }
  } else if (kind === 'volley') {
    // white, with bands of blue and yellow panels curving round it
    g.fillStyle = '#f7f6ef';
    g.fillRect(0, 0, W, H);
    const bands = ['#2d5bb8', '#f4c430', '#f7f6ef'];
    for (let b = 0; b < 6; b++) {
      g.fillStyle = bands[b % 3];
      g.beginPath();
      for (let x = 0; x <= W; x += 4) {
        const y = (b / 6) * H + Math.sin((x / W) * Math.PI * 2 + b) * 9;
        if (x) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      for (let x = W; x >= 0; x -= 4) g.lineTo(x, ((b + 1) / 6) * H + Math.sin((x / W) * Math.PI * 2 + b + 1) * 9);
      g.closePath();
      g.fill();
    }
    g.strokeStyle = 'rgba(40,40,50,0.35)';
    g.lineWidth = 1.5;
    for (let b = 1; b < 6; b++) {
      g.beginPath();
      for (let x = 0; x <= W; x += 4) {
        const y = (b / 6) * H + Math.sin((x / W) * Math.PI * 2 + b) * 9;
        if (x) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
    }
  } else if (kind === 'spike') {
    // bright yellow, soft, with little dimples
    g.fillStyle = '#ffd81f';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(160,120,0,0.25)' : 'rgba(255,255,200,0.3)';
      g.beginPath();
      g.arc(Math.random() * W, Math.random() * H, 1.6, 0, Math.PI * 2);
      g.fill();
    }
    // two black stripes round it, and a spot at either end: all yellow, you
    // couldn't tell it was turning
    g.fillStyle = '#1d1c18';
    for (const y of [H * 0.36, H * 0.64]) g.fillRect(0, y - 2.5, W, 5);
    g.fillRect(0, 0, W, 11);
    g.fillRect(0, H - 11, W, 11);
  } else {
    g.fillStyle = '#d4e33c';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 3000; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,220,0.25)' : 'rgba(120,140,20,0.2)';
      g.fillRect(Math.random() * W, Math.random() * H, 1.5, 1.5);
    }
    g.strokeStyle = '#f6f8ee';
    g.lineWidth = 5;
    g.beginPath();
    for (let x = 0; x <= W; x += 2) {
      const y = H / 2 + Math.sin((x / W) * Math.PI * 4) * (H / 4.5);
      if (x) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
