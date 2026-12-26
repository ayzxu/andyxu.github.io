/* The fight, the crowd and what becomes of them lean on one another. Whichever of them's
   asked for first, all of them have to load. */
import { beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => vi.resetModules());

const FIRST = {
  brawl: () => import('../brawl'),
  brawlPose: () => import('../brawlPose'),
  fightBody: () => import('../fightBody'),
  scrap: () => import('../scrap'),
  crowdSim: () => import('../crowdSim'),
  crowdPose: () => import('../crowdPose'),
  falls: () => import('../falls'),
  thrown: () => import('../thrown'),
  guide: () => import('../guide'),
  contact: () => import('../contact'),
  runner: () => import('../runner'),
  blasts: () => import('../blasts'),
};
for (const [name, load] of Object.entries(FIRST)) {
  it(`with ${name} first`, async () => {
    expect(Object.keys(await load()).length).toBeGreaterThan(0);
  });
}
