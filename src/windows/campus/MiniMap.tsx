/* MiniMap — the map in the corner: the ground about you, turning so that the
   way you're looking is always up, with you as an arrow in the lower middle
   of it. The faster you go the further it sees. Pins for what there is to do,
   anyone else who's about, an N on its rim, and your ride held at its edge
   when you've left it further off than that. Click it for the big one.

   The ground of it's drawn in squares, north up, each once (mapTiles.ts): a
   frame of the map itself is a few of those, turned, and the marks on it. */

import { useEffect, useRef, type RefObject } from 'react';
import { RADAR_DOWN, RADAR_NEAR, campusPlaces, mapBlips, onEdge, onRadar, radarZoom } from './campusMap';
import { INK, drawRide, drawYou } from './mapPaint';
import { MapTiles } from './mapTiles';
import type { PlayerState } from './runner';

/** Metres past the edge of it the ground's got ready */
const SOON = 40;
/** Further than this in a frame is being put somewhere, not going there */
const LEAP = 40;

export function MiniMap({ player, onOpen }: { player: RefObject<PlayerState>; onOpen: () => void }) {
  const box = useRef<HTMLButtonElement>(null);
  const screen = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = box.current!;
    const canvas = screen.current!;
    const pins = campusPlaces().filter((p) => p.pin);
    const ground = new MapTiles();
    const font = getComputedStyle(canvas).fontFamily || 'sans-serif';
    let [w, h, dpr] = [1, 1, 1];
    const fit = () => {
      w = Math.max(1, el.clientWidth);
      h = Math.max(1, el.clientHeight);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ground.scale(RADAR_NEAR * (w / 200), dpr);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    mapBlips.open++;

    let speed = 0;
    let last: [number, number] | null = null;
    let was = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - was) / 1000);
      was = now;
      const s = player.current;
      const g = canvas.getContext('2d');
      if (!s || !g || dt <= 0) return;
      const gone = last ? Math.hypot(s.x - last[0], s.z - last[1]) : 0;
      last = [s.x, s.z];
      if (gone < LEAP) speed += (gone / dt - speed) * (1 - Math.exp(-dt * 1.6));
      const k = radarZoom(speed) * (w / 200);
      const look = mapBlips.look;
      const [mx, my] = [w / 2, h * RADAR_DOWN];
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = INK.beyond;
      g.fillRect(0, 0, w, h);
      g.translate(mx, my);
      g.save();
      g.rotate(look);
      ground.draw(g, s.x, s.z, Math.hypot(mx, my) / k, SOON, k);
      g.restore();

      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const inside = (x: number, y: number, by: number) => Math.abs(x) < w / 2 + by && y > -my - by && y < h - my + by;
      g.font = `11px ${font}`;
      for (const p of pins) {
        const [x, y] = onRadar(p.x - s.x, p.z - s.z, look, k);
        if (!inside(x, y, 9)) continue;
        g.beginPath();
        g.arc(x, y, 9, 0, Math.PI * 2);
        g.fillStyle = '#ffffff';
        g.fill();
        g.lineWidth = 1.5;
        g.strokeStyle = 'rgba(16, 20, 24, 0.7)';
        g.stroke();
        g.fillStyle = '#000000';
        g.fillText(p.pin!, x, y + 0.5);
      }
      // (somebody's got next there: at the edge, if it's further than that)
      for (const o of mapBlips.next) {
        const [x, y] = onRadar(o.x - s.x, o.z - s.z, look, k);
        if (!inside(x, y, 7)) continue;
        g.beginPath();
        g.arc(x, y, 7, 0, Math.PI * 2);
        g.fillStyle = '#ffc72c';
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = '#101418';
        g.stroke();
      }
      for (const o of mapBlips.others) {
        const [x, y] = onRadar(o.x - s.x, o.z - s.z, look, k);
        if (!inside(x, y, 5)) continue;
        g.beginPath();
        g.arc(x, y, 4.5, 0, Math.PI * 2);
        g.fillStyle = '#5cc8ff';
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = '#101418';
        g.stroke();
      }
      if (s.mode !== 'ride' && !s.ride.gone) drawRide(g, ...onEdge(...onRadar(s.ride.x - s.x, s.ride.z - s.z, look, k), w, h, 10));
      // north, on the rim
      const [nx, ny] = onEdge(...onRadar(0, -1e4, look, 1), w, h, 11);
      g.beginPath();
      g.arc(nx, ny, 8, 0, Math.PI * 2);
      g.fillStyle = 'rgba(16, 20, 24, 0.86)';
      g.fill();
      g.font = `700 10.5px ${font}`;
      g.fillStyle = '#ffffff';
      g.fillText('N', nx, ny + 0.5);
      drawYou(g, 0, 0, look - s.facing, 0.8);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      mapBlips.open--;
      mapBlips.others.length = 0;
      ground.clear();
    };
  }, [player]);

  // (the Map button and M do the same: no need to stop at this one on the way round with Tab)
  return (
    <button ref={box} type="button" className="campus-radar" tabIndex={-1} aria-label="Open the map" title="Open the map (M)" onClick={onOpen}>
      <canvas ref={screen} aria-hidden />
    </button>
  );
}
