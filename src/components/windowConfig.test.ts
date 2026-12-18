import { describe, expect, it } from 'vitest';
import { projects } from '../data/projects';
import { writings } from '../data/writings';
import {
  APPS_FOLDER,
  DESKTOP_LABELS,
  WINDOW_META,
  routeForWindow,
  windowForRoute,
} from './windowConfig';

describe('deep links', () => {
  it('opens a project or essay by its slug', () => {
    expect(windowForRoute(`/projects/${projects[0].slug}`)).toBe(`project-${projects[0].slug}`);
    expect(windowForRoute(`/writings/${writings[0].slug}`)).toBe(`writing-${writings[0].slug}`);
  });

  it('opens the folder when the slug is not one of ours', () => {
    expect(windowForRoute('/projects/does-not-exist')).toBe('projects');
    expect(windowForRoute('/writings/does-not-exist')).toBe('writings');
  });

  it('knows nothing of other paths', () => {
    expect(windowForRoute('/nope')).toBeUndefined();
    expect(windowForRoute('/projects/a/b')).toBeUndefined();
  });

  it('round-trips every routable window', () => {
    for (const id of Object.keys(WINDOW_META) as (keyof typeof WINDOW_META)[]) {
      const route = routeForWindow(id);
      if (route) expect(windowForRoute(route)).toBe(id);
    }
  });
});

describe('the shared lists', () => {
  it('names only windows that exist', () => {
    for (const id of APPS_FOLDER) expect(WINDOW_META[id]).toBeDefined();
    for (const id of Object.keys(DESKTOP_LABELS)) expect(WINDOW_META).toHaveProperty(id);
  });

  it('keeps the Apps folder to what is not on the desktop (but for Settings)', () => {
    const onDesktop = new Set(Object.keys(DESKTOP_LABELS));
    expect(APPS_FOLDER.filter((id) => onDesktop.has(id))).toEqual(['settings']);
  });
});
