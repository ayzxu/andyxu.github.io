/* Window registry — IDs, default sizes and titles for every System 1 window
   that the desktop can open. Centralised so MenuBar, Desktop and the route
   sync logic all agree on the same set of windows.

   Two kinds of windows exist:
   - static windows (fixed apps/folders), listed in WINDOW_META; and
   - dynamic document windows (`project-<slug>`, `writing-<slug>`) whose
     titles come from the content data. Use getWindowMeta / routeForWindow /
     windowForRoute, which understand both kinds. */

import { getProject, projects } from '../data/projects';
import { getWriting, writings } from '../data/writings';

export type StaticWindowId =
  | 'readme'
  | 'projects'
  | 'fun'
  | 'about'
  | 'resume'
  | 'chess'
  | 'paint'
  | 'andywrite'
  | 'writings'
  | 'music'
  | 'apps'
  | 'calc'
  | 'puzzle'
  | 'asteroids'
  | 'terminal'
  | 'aboutmac'
  | 'trash'
  | 'settings'
  | 'campus'
  | 'derby'
  | 'dropguard';

export type WindowId =
  | StaticWindowId
  | `project-${string}`
  | `writing-${string}`;

export type WindowMeta = {
  title: string;
  /** Default content width in pixels */
  w: number;
  /** Default content height in pixels */
  h: number;
};

/* Default content sizes. The folder windows open noticeably larger than
   Read Me so they have room to display thumbnails / document icons. */
export const WINDOW_META: Record<StaticWindowId, WindowMeta> = {
  readme: { title: 'Read Me', w: 760, h: 700 },
  projects: { title: 'Projects', w: 640, h: 420 },
  fun: { title: 'Fun', w: 980, h: 740 },
  about: { title: 'About Me', w: 720, h: 620 },
  resume: { title: 'Résumé', w: 800, h: 720 },
  chess: { title: 'Andy Chess Bot', w: 720, h: 640 },
  // Fits the fixed-shape canvas plus its toolbar (a few px spare, so font
  // metrics can't tip it into a scrollbar)
  paint: { title: 'Paint', w: 700, h: 540 },
  andywrite: { title: 'AndyWrite', w: 760, h: 640 },
  // Tall enough for two rows of essays without a few-pixel scrollbar
  writings: { title: 'Writings', w: 640, h: 440 },
  music: { title: 'AndyMusic', w: 780, h: 620 },
  // Two rows of three: every app that isn't on the desktop
  apps: { title: 'Apps', w: 460, h: 440 },
  puzzle: { title: 'Puzzle', w: 320, h: 430 },
  // Tall enough for the keypad and the hint under it, with no scrollbar
  calc: { title: 'Calculator', w: 252, h: 410 },
  asteroids: { title: 'Asteroids', w: 720, h: 700 },
  terminal: { title: 'MacTerminal', w: 680, h: 520 },
  aboutmac: { title: 'About This Macintosh', w: 475, h: 300 },
  trash: { title: 'Trash', w: 560, h: 420 },
  // Titled for the theme at render time (settingsTitle in lib/settings)
  settings: { title: 'Control Panel', w: 640, h: 620 },
  // Big: it's a 3D world you walk around in
  campus: { title: 'Carnegie Mellon', w: 960, h: 640 },
  // a kart race on the campus: as big as the campus
  derby: { title: 'Desktop Derby', w: 960, h: 640 },
  dropguard: { title: 'System Notice', w: 440, h: 200 },
};

/** What's in the Apps folder: every app that isn't on the desktop, by name.
    The Apps window draws these and MacTerminal's `ls apps` lists them. */
export const APPS_FOLDER: StaticWindowId[] = [
  'music',
  'andywrite',
  'asteroids',
  'terminal',
  'paint',
  'settings',
];

/** The names under the desktop icons, by window. (Settings is named for the
    theme at render time: settingsTitle in lib/settings.) */
export const DESKTOP_LABELS = {
  readme: 'Read Me',
  projects: 'Projects',
  fun: 'Fun',
  about: 'About Me',
  resume: 'Résumé',
  chess: 'Andy Chess',
  campus: 'Campus',
  derby: 'Desktop Derby',
  writings: 'Writings',
  settings: 'Control Panel',
  apps: 'Apps',
  trash: 'Trash',
} as const satisfies Partial<Record<StaticWindowId, string>>;

/** The desktop icons that are folders (`ls` marks them with a slash) */
export const DESKTOP_FOLDERS: ReadonlySet<StaticWindowId> = new Set([
  'projects',
  'fun',
  'about',
  'writings',
  'apps',
  'trash',
]);

/* Default sizes for the dynamic document windows */
const PROJECT_WINDOW_SIZE = { w: 760, h: 680 };
const WRITING_WINDOW_SIZE = { w: 760, h: 680 };

/* --- dynamic document windows --------------------------------------------- */

export function projectWindowId(slug: string): WindowId {
  return `project-${slug}`;
}

export function writingWindowId(slug: string): WindowId {
  return `writing-${slug}`;
}

/** The project slug if `id` is a project case-study window, else null */
export function projectSlugFromWindowId(id: WindowId): string | null {
  return id.startsWith('project-') ? id.slice('project-'.length) : null;
}

/** The writing slug if `id` is a writing reader window, else null */
export function writingSlugFromWindowId(id: WindowId): string | null {
  return id.startsWith('writing-') ? id.slice('writing-'.length) : null;
}

/** Title + default size for any window id, static or dynamic. */
export function getWindowMeta(id: WindowId): WindowMeta {
  const projectSlug = projectSlugFromWindowId(id);
  if (projectSlug !== null) {
    const project = getProject(projectSlug);
    return { title: project?.title ?? 'Project', ...PROJECT_WINDOW_SIZE };
  }
  const writingSlug = writingSlugFromWindowId(id);
  if (writingSlug !== null) {
    const writing = getWriting(writingSlug);
    return { title: writing?.title ?? 'Document', ...WRITING_WINDOW_SIZE };
  }
  return WINDOW_META[id as StaticWindowId];
}

/* --- routes ---------------------------------------------------------------- */

/* The content windows that map to deep-link routes. The Read Me window and
   the system windows (aboutmac, trash, dropguard) are not routable. */
const ROUTE_FOR_STATIC_WINDOW: Partial<Record<StaticWindowId, string>> = {
  projects: '/projects',
  fun: '/fun',
  about: '/about',
  resume: '/resume',
  chess: '/chess',
  paint: '/paint',
  andywrite: '/write',
  writings: '/writings',
  music: '/music',
  apps: '/apps',
  calc: '/calc',
  puzzle: '/puzzle',
  asteroids: '/asteroids',
  terminal: '/terminal',
  settings: '/settings',
  campus: '/cmu',
  derby: '/derby',
};

/** Deep-link route for a window, if it has one. */
export function routeForWindow(id: WindowId): string | undefined {
  const projectSlug = projectSlugFromWindowId(id);
  if (projectSlug !== null) {
    return getProject(projectSlug) ? `/projects/${projectSlug}` : undefined;
  }
  const writingSlug = writingSlugFromWindowId(id);
  if (writingSlug !== null) {
    return getWriting(writingSlug) ? `/writings/${writingSlug}` : undefined;
  }
  return ROUTE_FOR_STATIC_WINDOW[id as StaticWindowId];
}

const WINDOW_FOR_STATIC_ROUTE: Record<string, WindowId> = Object.fromEntries(
  Object.entries(ROUTE_FOR_STATIC_WINDOW).map(([id, route]) => [route, id]),
) as Record<string, WindowId>;

/** Window for a deep-link route (e.g. '/projects/chess-ai'), if any. */
export function windowForRoute(path: string): WindowId | undefined {
  const direct = WINDOW_FOR_STATIC_ROUTE[path];
  if (direct) return direct;

  // A link to a project or essay that isn't there (mistyped, or since
  // removed) opens the folder it would have been in.
  const projectMatch = /^\/projects\/([\w-]+)$/.exec(path);
  if (projectMatch) {
    return getProject(projectMatch[1]) ? projectWindowId(projectMatch[1]) : 'projects';
  }
  const writingMatch = /^\/writings\/([\w-]+)$/.exec(path);
  if (writingMatch) {
    return getWriting(writingMatch[1]) ? writingWindowId(writingMatch[1]) : 'writings';
  }
  return undefined;
}

/* Re-export the content lists for callers that build window menus/icons */
export { projects, writings };
