import { describe, expect, it } from 'vitest';
import { introFrame, lowestFrame, type IntroMode } from './introTimeline';
import { IPHONE_GEOMETRY, MAC_GEOMETRY, computeStartupLayout, hoverPoint, screenCentre } from './startupGeometry';
import { tetherPath, tetherSwing } from './tether';

const SCREENS = [
  { w: 1440, h: 900 },
  { w: 1024, h: 1200 },
  { w: 390, h: 844 },
];
const devices = [MAC_GEOMETRY, IPHONE_GEOMETRY];

describe('the cable', () => {
  it('starts at the plug, and runs off the bottom of the frame however far back the camera is', () => {
    for (const device of devices)
      for (const screen of SCREENS) {
        const layout = computeStartupLayout(device, screen);
        const path = tetherPath(device.tether, lowestFrame(layout, device));
        expect(path.at(0)).toMatchObject(device.tether.port);
        for (const mode of ['cold', 'warm', 'shutdown', 'exterior', 'orbit', 'orbit-in', 'orbit-out'] as IntroMode[])
          for (let t = 0; t <= 6200; t += 100) {
            const f = introFrame(mode, t, t, layout, device.crt);
            const swing = tetherSwing(device.tether, hoverPoint(device.tether.port, f.hover, device), f.sway);
            const zoom = layout.pxPerUnit * Math.exp(f.camera.logScale);
            const bottom = device.glass.y + device.glass.h / 2 + (layout.vh - screenCentre(f.camera, layout).y) / zoom;
            // (its far end, swung with the rest of it)
            const end = path.at(1);
            const a = (swing.turn * Math.PI) / 180;
            const [dx, dy] = [end.x - device.tether.port.x, end.y - device.tether.port.y];
            expect(device.tether.port.y + swing.y + dx * Math.sin(a) + dy * Math.cos(a), `${mode} at ${t}`).toBeGreaterThan(bottom);
          }
      }
  });

  it('stays in its plug as the machine floats, its slack a little behind', () => {
    for (const device of devices) {
      const { port, sag } = device.tether;
      const plug = hoverPoint(port, { rise: 5, roll: 0.4 }, device);
      const swing = tetherSwing(device.tether, plug, { x: 5, y: 0 });
      expect({ x: port.x + swing.x, y: port.y + swing.y }).toEqual(plug);
      // (clockwise is negative: what hangs below goes to the right)
      expect(swing.turn).toBeLessThan(0);
      expect(Math.abs(swing.turn)).toBeLessThan(5);
      expect(tetherSwing(device.tether, port, { x: 0, y: 0 }).turn).toBeCloseTo(0, 9);
      expect(sag.y).toBeGreaterThan(port.y);
    }
  });

  it('has a point for the pulse all the way along, moving steadily', () => {
    const { at, length } = tetherPath(MAC_GEOMETRY.tether, 900);
    let was = at(0);
    for (let i = 1; i <= 200; i++) {
      const now = at(i / 200);
      expect(Math.hypot(now.x - was.x, now.y - was.y)).toBeCloseTo(length / 200, 1);
      was = now;
    }
  });
});
