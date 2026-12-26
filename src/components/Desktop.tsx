/* Desktop — the interactive System 1 desktop. Owns window lifecycle (open /
   close / focus + z-order), desktop-icon selection, the shared image Lightbox
   and URL sync (deep links /projects, /fun, /about; otherwise /desktop). */

import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { replacePath } from '../lib/address';
import { warmPeople } from '../windows/campus/peopleFiles';

import MenuBar from './MenuBar';
import PhoneStatusBar from './PhoneStatusBar';
import PhoneHome from './PhoneHome';
import MacWindow from './MacWindow';
import DesktopIcon from './DesktopIcon';
import Lightbox from './Lightbox';
import {
  DocumentIcon,
  FolderIcon,
  SettingsIcon,
  TrashIcon,
  ChessIcon,
  CampusIcon,
  DerbyIcon,
} from './PixelIcons';
import Dock from './Dock';
import { ModernIcon } from './ModernIcons';
import Screensaver from './Screensaver';
import {
  DESKTOP_LABELS,
  WINDOW_META,
  getWindowMeta,
  routeForWindow,
  projectSlugFromWindowId,
  writingSlugFromWindowId,
  type WindowId,
} from './windowConfig';
import { getProject } from '../data/projects';
import { getWriting } from '../data/writings';
import { useViewport } from '../hooks/useViewport';
import {
  centerWindowPosition,
  clampWindowPosition,
  getCascadeOffset,
  getDefaultWindowSize,
  getMaxWindowSize,
  getViewport,
  isCompactIcons,
  windowArea,
} from '../lib/windowBounds';
import {
  DESKTOP_ICON_IDS,
  getDefaultIconPositions,
  clampIconPosition,
  type DesktopIconId,
  type IconPositions,
  type MarqueeRect,
} from '../lib/iconLayout';
import { useIconDrag } from './useIconDrag';
import { useMarqueeSelect } from './useMarqueeSelect';
import ShadowUser from './ShadowUser';
import ShadowOrb from './ShadowOrb';
import { playBasso, playWindowClick } from '../lib/sounds';
import { phoneLayout } from '../lib/phoneLayout';
import { README_CHECKLIST } from '../lib/readmeChecklist';

import ReadMeWindow from '../windows/ReadMeWindow';
import { WALLPAPERS } from '../lib/wallpapers';
import ErrorBoundary, { WindowCrash } from './ErrorBoundary';
import { CampusBoot } from '../windows/campus/CampusLoader';
import { afterOpening, isOpening } from '../windows/campus/boot';
import { getSettings, settingsTitle, useSettings } from '../lib/settings';

/* The campus world brings Three.js with it, so it loads only when opened */
/* Every window but the Read Me (open from the start) loads when it's first
   opened, so a first visit downloads only the desktop. Once the desktop is
   live and the page has settled they're all fetched in the background, so
   opening one is instant by the time anyone clicks; the campus, much the biggest, waits until the
   pointer (or the keyboard) reaches its icon. */
const LOADERS = {
  ProjectsWindow: () => import('../windows/ProjectsWindow'),
  ProjectWindow: () => import('../windows/ProjectWindow'),
  WritingsWindow: () => import('../windows/WritingsWindow'),
  WritingReaderWindow: () => import('../windows/WritingReaderWindow'),
  TerminalWindow: () => import('../windows/TerminalWindow'),
  FunWindow: () => import('../windows/FunWindow'),
  AboutWindow: () => import('../windows/AboutWindow'),
  ResumeWindow: () => import('../windows/ResumeWindow'),
  ChessWindow: () => import('../windows/ChessWindow'),
  PaintWindow: () => import('../windows/PaintWindow'),
  AndyWriteWindow: () => import('../windows/AndyWriteWindow'),
  MusicWindow: () => import('../windows/MusicWindow'),
  PuzzleWindow: () => import('../windows/PuzzleWindow'),
  CalculatorWindow: () => import('../windows/CalculatorWindow'),
  AppsWindow: () => import('../windows/AppsWindow'),
  AsteroidsWindow: () => import('../windows/AsteroidsWindow'),
  TrashWindow: () => import('../windows/TrashWindow'),
  SettingsWindow: () => import('../windows/SettingsWindow'),
};
const ProjectsWindow = lazy(LOADERS.ProjectsWindow);
const ProjectWindow = lazy(LOADERS.ProjectWindow);
const WritingsWindow = lazy(LOADERS.WritingsWindow);
const WritingReaderWindow = lazy(LOADERS.WritingReaderWindow);
const TerminalWindow = lazy(LOADERS.TerminalWindow);
const FunWindow = lazy(LOADERS.FunWindow);
const AboutWindow = lazy(LOADERS.AboutWindow);
const ResumeWindow = lazy(LOADERS.ResumeWindow);
const ChessWindow = lazy(LOADERS.ChessWindow);
const PaintWindow = lazy(LOADERS.PaintWindow);
const AndyWriteWindow = lazy(LOADERS.AndyWriteWindow);
const MusicWindow = lazy(LOADERS.MusicWindow);
const PuzzleWindow = lazy(LOADERS.PuzzleWindow);
const CalculatorWindow = lazy(LOADERS.CalculatorWindow);
const AppsWindow = lazy(LOADERS.AppsWindow);
const AsteroidsWindow = lazy(LOADERS.AsteroidsWindow);
const TrashWindow = lazy(LOADERS.TrashWindow);
const SettingsWindow = lazy(LOADERS.SettingsWindow);
/* (the people's files start with the code, not after it: your own body is
   in them, and it should be there when the campus first draws) */
const loadCampus = () => {
  warmPeople();
  return import('../windows/campus/CampusWindow');
};
const CampusWindow = lazy(loadCampus);
/* the derby races on the campus, so it's as big and waits the same way */
const loadDerby = () => {
  warmPeople();
  return import('../windows/derby/DerbyWindow');
};
const DerbyWindow = lazy(loadDerby);

/** Fetch every window's code (not the campus) while the browser is idle */
function warmWindows() {
  for (const load of Object.values(LOADERS)) void load();
}

/** After the first paint and a breath: `fn` when the browser is idle */
function whenSettled(fn: () => void, delay = 2500): () => void {
  let idle = 0;
  const timer = window.setTimeout(() => {
    if ('requestIdleCallback' in window) idle = window.requestIdleCallback(fn, { timeout: 4000 });
    else fn();
  }, delay);
  return () => {
    window.clearTimeout(timer);
    if (idle && 'cancelIdleCallback' in window) window.cancelIdleCallback(idle);
  };
}

/* Desktop wallpapers cycle with a slow crossfade, unless Settings pins one.
   The starting wallpaper is randomized per visit (chosen once at module load
   so it survives remounts). */
const DESKTOP_BACKGROUNDS = WALLPAPERS;
const INITIAL_BG_INDEX = Math.floor(Math.random() * DESKTOP_BACKGROUNDS.length);
const BG_ROTATE_INTERVAL_MS = 30_000;

/* `seq` is when the window was opened. Windows render in that order and
   stack by z-index, so bringing one to the front never moves its DOM node:
   a moved node reloads an embedded PDF and pauses any playing video. */
type OpenWin = { id: WindowId; x: number; y: number; seq: number };

let windowSeq = 0;
const nextSeq = () => ++windowSeq;

/** Brief, randomized "loading" beat (with the hourglass cursor) before a
   window mounts — varying it slightly makes the "loading" feel less robotic. */
const OPEN_DELAY_MIN_MS = 150;
const OPEN_DELAY_MAX_MS = 350;

/** Something outside the desktop asking it to open a window. A new nonce is a
    new request, even for the same window. */
export type OpenRequest = { id: WindowId; section?: string; nonce: number };

type DesktopProps = {
  /** Window to open on top at boot, derived from a deep-link route */
  initialWindow?: WindowId;
  /** False while the desktop is still only a picture on the startup screen:
      the camera is diving in (or pulling out) and nothing should start yet */
  live: boolean;
  request: OpenRequest | null;
  onOrbit: () => void;
  onShutDown: () => void;
  /** Called once the first photo has loaded and decoded, so the startup film
      can wait for it before it uncovers the desktop */
  onPictureReady?: () => void;
};

const DESKTOP_ICONS: {
  id: DesktopIconId;
  label: string;
  icon: React.ReactNode;
}[] = [
  { id: 'readme', label: DESKTOP_LABELS.readme, icon: <DocumentIcon className="w-full h-full" /> },
  { id: 'projects', label: DESKTOP_LABELS.projects, icon: <FolderIcon className="w-full h-full" /> },
  { id: 'fun', label: DESKTOP_LABELS.fun, icon: <FolderIcon className="w-full h-full" /> },
  { id: 'about', label: DESKTOP_LABELS.about, icon: <FolderIcon className="w-full h-full" /> },
  { id: 'resume', label: DESKTOP_LABELS.resume, icon: <DocumentIcon className="w-full h-full" /> },
  { id: 'chess', label: DESKTOP_LABELS.chess, icon: <ChessIcon className="w-full h-full" /> },
  { id: 'campus', label: DESKTOP_LABELS.campus, icon: <CampusIcon className="w-full h-full" /> },
  { id: 'derby', label: DESKTOP_LABELS.derby, icon: <DerbyIcon className="w-full h-full" /> },
  { id: 'writings', label: DESKTOP_LABELS.writings, icon: <FolderIcon className="w-full h-full" /> },
  { id: 'settings', label: DESKTOP_LABELS.settings, icon: <SettingsIcon className="w-full h-full" /> },
  { id: 'apps', label: DESKTOP_LABELS.apps, icon: <FolderIcon className="w-full h-full" /> },
  { id: 'trash', label: DESKTOP_LABELS.trash, icon: <TrashIcon className="w-full h-full" /> },
];

/** Shorter names under the phone's tiles, where a long one won't fit */
const PHONE_LABELS: Partial<Record<DesktopIconId, string>> = {
  derby: 'Derby',
  settings: 'Settings',
};

/** Whether the Dock is showing (modern theme, not a phone) */
function hasDock(theme: string, compact: boolean): boolean {
  return theme === 'modern' && !compact;
}

/** How long a phone app takes to shrink back into its tile */
const PHONE_CLOSE_MS = 240;

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function buildInitialWindows(initialWindow?: WindowId): OpenWin[] {
  const screen = getViewport();
  // A phone wakes to its home screen (the hello is a widget there); a deep
  // link still opens its app
  if (isCompactIcons(screen) && (!initialWindow || initialWindow === 'readme')) return [];
  const viewport = windowArea(screen, hasDock(getSettings().theme, isCompactIcons(screen)));
  const readmeSize = getDefaultWindowSize(WINDOW_META.readme, viewport);
  const readmePos = centerWindowPosition(readmeSize, viewport);
  const wins: OpenWin[] = [{ id: 'readme', ...readmePos, seq: nextSeq() }];
  if (initialWindow && initialWindow !== 'readme') {
    const off = getCascadeOffset(viewport);
    const size = getDefaultWindowSize(getWindowMeta(initialWindow), viewport);
    wins.push({
      id: initialWindow,
      seq: nextSeq(),
      ...clampWindowPosition(
        { x: readmePos.x + off, y: readmePos.y + Math.round(off * 0.6) },
        size,
        viewport,
      ),
    });
  }
  return wins;
}

function iconIdToWindow(id: DesktopIconId): WindowId {
  return id;
}

/* --- visited tracking — feeds the Read Me "check these out" checklist ------ */
const VISITED_STORAGE_KEY = 'visited-windows';

function readVisitedWindows(): Set<WindowId> {
  try {
    const raw = localStorage.getItem(VISITED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    return new Set(
      Array.isArray(parsed) ? (parsed.filter((x) => typeof x === 'string') as WindowId[]) : [],
    );
  } catch {
    return new Set();
  }
}

export default function Desktop({
  initialWindow,
  live,
  request,
  onOrbit,
  onShutDown,
  onPictureReady,
}: DesktopProps) {
  const viewport = useViewport();
  const compactIcons = isCompactIcons(viewport);
  /* Phones get a phone: a status bar, a home screen and full-screen apps */
  const phone = compactIcons ? phoneLayout(viewport) : null;
  const settings = useSettings();
  /* Windows open, size and move above the Dock when there is one */
  const winArea = windowArea(viewport, hasDock(settings.theme, compactIcons));
  const maxWindowSize = getMaxWindowSize(winArea);
  const prevCompact = useRef(compactIcons);

  /* Rotating wallpaper: advance every BG_ROTATE_INTERVAL_MS; layers crossfade
     via CSS opacity transitions (see .mac-desktop-bg in index.css). */
  const pinnedBg =
    typeof settings.wallpaper === 'number' && settings.wallpaper < DESKTOP_BACKGROUNDS.length
      ? settings.wallpaper
      : null;
  const [shuffleIndex, setShuffleIndex] = useState(INITIAL_BG_INDEX);
  /* the photos either side of this one (next to crossfade to) load only once
     the page has settled, and the windows' code with them */
  const [settled, setSettled] = useState(false);
  const settledNow = useRef(false);
  /* Not while the startup film is still playing: the desktop mounts as the
     film starts, and eighteen chunks arriving and running mid-dive would
     compete with the camera for the main thread. Nor while the campus is
     opening over the desktop: on a slow connection they'd share the line
     with its own files (boot.ts), so the page settles again once it's in. */
  useEffect(() => {
    if (!live) return;
    let cancel = () => {};
    const settle = () => {
      cancel = whenSettled(() => {
        if (isOpening()) cancel = afterOpening(settle);
        else {
          settledNow.current = true;
          setSettled(true);
          warmWindows();
        }
      });
    };
    settle();
    return () => cancel();
  }, [live]);
  /* the campus's code (and three.js) starts coming the moment the pointer or
     keyboard reaches its icon or Dock item, a beat before the click; the
     derby's likewise */
  useEffect(() => {
    const wanted = { campus: loadCampus, derby: loadDerby };
    const reach = (e: Event) => {
      if (!(e.target instanceof Element)) return;
      for (const [id, load] of Object.entries(wanted) as [keyof typeof wanted, () => Promise<unknown>][]) {
        if (!e.target.closest(`[data-window="${id}"]`)) continue;
        void load();
        delete wanted[id];
      }
      if (Object.keys(wanted).length) return;
      document.removeEventListener('pointerover', reach);
      document.removeEventListener('focusin', reach);
    };
    document.addEventListener('pointerover', reach);
    document.addEventListener('focusin', reach);
    return () => {
      document.removeEventListener('pointerover', reach);
      document.removeEventListener('focusin', reach);
    };
  }, []);
  useEffect(() => {
    if (pinnedBg !== null) return;
    const t = setInterval(() => {
      // (not before the next photo has been fetched, which waits for a
      // campus that's opening; nor while one is: a new photo would come down
      // the line with its files)
      if (settledNow.current && !isOpening()) setShuffleIndex((i) => (i + 1) % DESKTOP_BACKGROUNDS.length);
    }, BG_ROTATE_INTERVAL_MS);
    return () => clearInterval(t);
  }, [pinnedBg]);
  const bgIndex = pinnedBg ?? shuffleIndex;

  /* The startup film uncovers the desktop as the camera dives in. The photo
     it will show is fetched as the desktop mounts and decoded here, off the
     page, so it's ready to draw by then; the film waits for this if it has
     to (see App). A photo that fails to load still says it's done. */
  const firstBg = useRef(DESKTOP_BACKGROUNDS[bgIndex].src);
  const pictureReady = useRef(onPictureReady);
  pictureReady.current = onPictureReady;
  useEffect(() => {
    let gone = false;
    const img = new Image();
    img.decoding = 'async';
    img.src = firstBg.current;
    const done = () => {
      if (!gone) pictureReady.current?.();
    };
    img.decode().then(done, done);
    return () => {
      gone = true;
    };
  }, []);

  const [openWins, setOpenWins] = useState<OpenWin[]>(() =>
    buildInitialWindows(initialWindow),
  );
  const [selectedIcons, setSelectedIcons] = useState<Set<DesktopIconId>>(
    () => new Set(),
  );
  const [iconPositions, setIconPositions] = useState<IconPositions>(() => {
    const vp = getViewport();
    return getDefaultIconPositions(vp, isCompactIcons(vp));
  });
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(
    null,
  );
  /* Rubber-band drawn by the AndyAI shadow user (see ShadowUser.tsx) — kept
     here so it renders inside the icon layer with true desktop stacking. */
  const [ghostMarquee, setGhostMarquee] = useState<MarqueeRect | null>(null);
  /* Bumped by "Replay Tour" in the Apple menu — remounts the AndyAI tour;
     nonzero also tells it to bypass its played-once memory. */
  const [tourNonce, setTourNonce] = useState(0);
  const [visited, setVisited] = useState<Set<WindowId>>(readVisitedWindows);

  /* Every window that gets opened (icon, menu, deep link, checklist) lands in
     openWins, so watching it is enough to keep the visited set current. */
  useEffect(() => {
    setVisited((prev) => {
      if (openWins.every((w) => prev.has(w.id))) return prev;
      const next = new Set(prev);
      for (const w of openWins) next.add(w.id);
      try {
        localStorage.setItem(VISITED_STORAGE_KEY, JSON.stringify([...next]));
      } catch {
        /* storage unavailable — checklist still works for this session */
      }
      return next;
    });
  }, [openWins]);
  /* Phone: where each app was opened from (it zooms out of that tile), and
     the apps shrinking back into theirs on the way home */
  const origins = useRef(new Map<WindowId, { x: number; y: number }>());
  const [closing, setClosing] = useState<Set<WindowId>>(() => new Set());
  const closingTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (closingTimer.current !== null) window.clearTimeout(closingTimer.current);
    },
    [],
  );
  const [busy, setBusy] = useState(false);
  const busyTimer = useRef<number | null>(null);
  /* Windows asked to open while another is "loading" — drained in order */
  const openQueue = useRef<WindowId[]>([]);
  /* Windows that have had their hourglass beat this visit */
  const loadedOnce = useRef<Set<WindowId>>(new Set());

  /* Toggle the hourglass cursor on <body> while a window is "loading".
     The cleanup also runs on unmount, so shutting down mid-load can't leave
     the hourglass cursor stuck on the exterior screen. */
  useEffect(() => {
    document.body.classList.toggle('mac-busy', busy);
    return () => document.body.classList.remove('mac-busy');
  }, [busy]);

  /* Clear any pending open timer on unmount */
  useEffect(
    () => () => {
      if (busyTimer.current !== null) window.clearTimeout(busyTimer.current);
    },
    [],
  );

  /* Re-layout icons when switching column ↔ compact; clamp on mere resize */
  useEffect(() => {
    if (prevCompact.current !== compactIcons) {
      setIconPositions(getDefaultIconPositions(viewport, compactIcons));
      prevCompact.current = compactIcons;
      return;
    }
    setIconPositions((prev) => {
      const next = { ...prev };
      for (const id of DESKTOP_ICON_IDS) {
        next[id] = clampIconPosition(prev[id], viewport);
      }
      return next;
    });
  }, [compactIcons, viewport]);

  const mountWindow = (id: WindowId) =>
    setOpenWins((wins) => {
      if (wins.some((w) => w.id === id)) return wins;
      const n = wins.length;
      const off = getCascadeOffset(winArea);
      const size = getDefaultWindowSize(getWindowMeta(id), winArea);
      return [
        ...wins,
        {
          id,
          seq: nextSeq(),
          ...clampWindowPosition(
            { x: 88 + n * off, y: 70 + n * off },
            size,
            winArea,
          ),
        },
      ];
    });

  const openWindow = (id: WindowId) => {
    // Shrinking away? Keep it instead
    if (closing.has(id)) {
      setClosing((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
    // Already open → bring it to the front instantly, no "loading".
    if (openWins.some((w) => w.id === id)) {
      setOpenWins((wins) => {
        const w = wins.find((x) => x.id === id);
        if (!w) return wins;
        return [...wins.filter((x) => x.id !== id), w];
      });
      return;
    }
    // Opened before this visit → no "loading" beat: the hourglass only shows
    // the first time each window opens.
    // A phone opens apps at once, the way a phone does.
    if ((phone || loadedOnce.current.has(id)) && busyTimer.current === null) {
      mountWindow(id);
      playWindowClick(true);
      return;
    }
    // New window → flash the hourglass for a beat, then mount it. Opens
    // requested while one is already "loading" are queued, not dropped.
    if (busyTimer.current !== null) {
      if (!openQueue.current.includes(id)) openQueue.current.push(id);
      return;
    }
    setBusy(true);
    const delay =
      OPEN_DELAY_MIN_MS +
      Math.random() * (OPEN_DELAY_MAX_MS - OPEN_DELAY_MIN_MS);
    busyTimer.current = window.setTimeout(() => {
      busyTimer.current = null;
      setBusy(false);
      loadedOnce.current.add(id);
      mountWindow(id);
      playWindowClick(true);
      const next = openQueue.current.shift();
      if (next) openWindow(next);
    }, delay);
  };

  /* Opened while the camera is still on its way in, so it's there on landing.
     `section` scrolls that window, until it's closed. */
  const [section, setSection] = useState<OpenRequest | null>(null);
  const served = useRef(0);
  useEffect(() => {
    if (!request || request.nonce === served.current) return;
    served.current = request.nonce;
    setSection(request.section ? request : null);
    openWindow(request.id);
    // openWindow is rebuilt every render; only a new request should run this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  const openDropGuard = () => {
    // Classic Mac error beep as the "don't do that" dialog pops up.
    playBasso();
    const size = getDefaultWindowSize(WINDOW_META.dropguard, winArea);
    const pos = centerWindowPosition(size, winArea);
    setOpenWins((wins) => {
      const rest = wins.filter((w) => w.id !== 'dropguard');
      return [...rest, { id: 'dropguard', ...pos, seq: nextSeq() }];
    });
  };

  const {
    draggingIds,
    onIconPointerDown,
    onIconPointerMove,
    onIconPointerUp,
  } = useIconDrag({
    positions: iconPositions,
    setPositions: setIconPositions,
    viewport,
    selectedIcons,
    onSelectSingle: (id) => setSelectedIcons(new Set([id])),
    onOpen: (id) => openWindow(iconIdToWindow(id)),
    onDropOnTarget: () => openDropGuard(),
    // iPhone mode: a single tap launches the app
    openOnSingleTap: compactIcons,
  });

  const {
    layerRef,
    marquee,
    onSurfacePointerDown,
  } = useMarqueeSelect({
    iconPositions,
    onSelectionChange: setSelectedIcons,
    disabled: draggingIds.size > 0,
  });

  /* The icons moved last sit on top of the others, as in the Finder */
  const [raisedIcons, setRaisedIcons] = useState<Set<DesktopIconId>>(
    () => new Set(),
  );
  useEffect(() => {
    if (draggingIds.size > 0) setRaisedIcons(draggingIds);
  }, [draggingIds]);

  /* Keep the URL in step with the topmost window so links stay shareable.
     Not while the desktop is still on the startup screen, so a reload
     mid-intro replays the intro rather than deep-linking past it. */
  useEffect(() => {
    if (!live) return;
    const top = openWins[openWins.length - 1];
    const route = top ? routeForWindow(top.id) : undefined;
    replacePath(route ?? '/desktop');
  }, [openWins, live]);

  const closeWindow = (id: WindowId) => {
    if (openWins.some((w) => w.id === id)) playWindowClick(false);
    if (id === section?.id) setSection(null);
    origins.current.delete(id);
    setOpenWins((wins) => wins.filter((w) => w.id !== id));
  };

  /** Phone: open an app from its tile, so it zooms out of it */
  const openFromHome = (id: WindowId, from: { x: number; y: number }) => {
    origins.current.set(id, from);
    openWindow(id);
  };

  const focusWindow = (id: WindowId) =>
    setOpenWins((wins) => {
      const w = wins.find((x) => x.id === id);
      if (!w || wins[wins.length - 1].id === id) return wins;
      return [...wins.filter((x) => x.id !== id), w];
    });

  const closeActive = () => {
    const top = openWins[openWins.length - 1];
    if (top) closeWindow(top.id);
  };

  /* iPhone mode: the home button returns to the icon grid — every "app"
     closes, like pressing home on an actual iPhone. */
  const goHome = () => {
    setSection(null);
    if (!phone || prefersReducedMotion() || openWins.length === 0) {
      origins.current.clear();
      setOpenWins([]);
      return;
    }
    // The app on top shrinks back into its tile, then everything closes
    const leaving = new Set(openWins.map((w) => w.id));
    setClosing(leaving);
    if (closingTimer.current !== null) window.clearTimeout(closingTimer.current);
    closingTimer.current = window.setTimeout(() => {
      closingTimer.current = null;
      setOpenWins((wins) => wins.filter((w) => !leaving.has(w.id)));
      setClosing((prev) => {
        const next = new Set(prev);
        for (const id of leaving) {
          if (next.delete(id)) origins.current.delete(id);
        }
        return next;
      });
    }, PHONE_CLOSE_MS);
  };

  const onOpenImage = (src: string, alt: string) => setLightbox({ src, alt });

  return (
    <div
      className="desktop-root mac-desktop-surface"
      // The photo's brightness under the menu bar and the Dock, for the
      // modern theme's glass to adapt to
      data-menu-tone={DESKTOP_BACKGROUNDS[bgIndex].menu}
      data-dock-tone={DESKTOP_BACKGROUNDS[bgIndex].dock}
    >
      {DESKTOP_BACKGROUNDS.map((bg, i) => {
        /* (and till the page has settled there's only the one: each is a
           full-screen layer, and the startup film has enough to carry) */
        if (!settled && i !== bgIndex) return null;
        /* Only the photo on screen, the one fading out and the next one carry
           an image, so a visit downloads them as they rotate in rather than
           all ten up front */
        const n = DESKTOP_BACKGROUNDS.length;
        const near =
          i === bgIndex || (settled && (i === (bgIndex + 1) % n || i === (bgIndex - 1 + n) % n));
        return (
          <div
            key={bg.src}
            aria-hidden
            className="mac-desktop-bg"
            style={
              {
                '--desktop-bg': near ? `url(${bg.src})` : 'none',
                '--desktop-bg-focus': bg.focus,
                '--desktop-bg-tint': bg.tint,
                opacity: i === bgIndex ? 1 : 0,
              } as React.CSSProperties
            }
          />
        );
      })}
      {phone ? (
        <PhoneStatusBar
          inApp={openWins.some((w) => !closing.has(w.id))}
          onOpenWindow={openWindow}
          onShutDown={onShutDown}
          onOrbit={() => {
            setTourNonce(0);
            onOrbit();
          }}
          onReplayTour={() => setTourNonce((n) => n + 1)}
        />
      ) : (
      <MenuBar
        onOpenWindow={openWindow}
        onCloseActive={closeActive}
        onShutDown={onShutDown}
        onOrbit={() => {
          // A replayed tour has had its turn; don't start it over on return
          setTourNonce(0);
          onOrbit();
        }}
        onReplayTour={() => setTourNonce((n) => n + 1)}
        hasActiveWindow={openWins.length > 0}
      />
      )}

      {phone && (
        <div className="phone-home-layer">
          <PhoneHome
            layout={phone}
            theme={settings.theme}
            apps={DESKTOP_ICONS.map((ic) => ({
              id: ic.id,
              label: PHONE_LABELS[ic.id] ?? ic.label,
              icon: ic.icon,
            }))}
            pressed={selectedIcons}
            checklist={{
              done: README_CHECKLIST.filter((t) => visited.has(t.id)).length,
              total: README_CHECKLIST.length,
            }}
            onOpen={openFromHome}
          />
        </div>
      )}

      {!phone && (
      <div
        ref={layerRef}
        className={[
          'desktop-icons-layer',
          compactIcons && 'desktop-icons-layer--ios',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <div
          className="desktop-surface"
          onPointerDown={onSurfacePointerDown}
          aria-hidden
        />
        {marquee && marquee.width + marquee.height > 0 && (
          <div
            className="selection-marquee"
            style={{
              left: marquee.left,
              top: marquee.top,
              width: marquee.width,
              height: marquee.height,
            }}
          />
        )}
        {ghostMarquee && ghostMarquee.width + ghostMarquee.height > 0 && (
          <div
            className="selection-marquee"
            style={{
              left: ghostMarquee.left,
              top: ghostMarquee.top,
              width: ghostMarquee.width,
              height: ghostMarquee.height,
            }}
          />
        )}
        {DESKTOP_ICONS.map((ic) => (
          <DesktopIcon
            key={ic.id}
            id={ic.id}
            label={ic.id === 'settings' ? settingsTitle(settings.theme) : ic.label}
            icon={
              settings.theme === 'modern' ? (
                <ModernIcon id={ic.id} className="w-full h-full" />
              ) : (
                ic.icon
              )
            }
            x={iconPositions[ic.id].x}
            y={iconPositions[ic.id].y}
            selected={selectedIcons.has(ic.id)}
            dragging={draggingIds.has(ic.id)}
            raised={raisedIcons.has(ic.id)}
            onPointerDown={onIconPointerDown}
            onPointerMove={onIconPointerMove}
            onPointerUp={onIconPointerUp}
            onKeyboardSelect={(id) => setSelectedIcons(new Set([id]))}
            onOpen={(id) => openWindow(iconIdToWindow(id))}
          />
        ))}
      </div>
      )}

      {[...openWins].sort((a, b) => a.seq - b.seq).map((win) => {
        const i = openWins.indexOf(win);
        const meta = getWindowMeta(win.id);
        const size = getDefaultWindowSize(meta, winArea);
        return (
          <MacWindow
            key={win.id}
            title={win.id === 'settings' ? settingsTitle(settings.theme) : meta.title}
            initial={{ x: win.x, y: win.y }}
            width={size.w}
            height={size.h}
            maxSize={maxWindowSize}
            viewport={winArea}
            z={i}
            active={i === openWins.length - 1}
            onClose={() => closeWindow(win.id)}
            onFocus={() => focusWindow(win.id)}
            // iPhone mode: apps go fullscreen; system alerts stay dialogs
            fullscreen={compactIcons && win.id !== 'dropguard'}
            onHome={goHome}
            origin={origins.current.get(win.id)}
            closing={closing.has(win.id)}
          >
            {/* a window that fails shows why, instead of blanking the desktop */}
            <ErrorBoundary
              needsWebGL={win.id === 'campus' || win.id === 'derby'}
              fallback={(crash) => <WindowCrash title={meta.title} {...crash} />}
            >
              <Suspense fallback={<p className="window-loading">Loading…</p>}>
                {win.id === 'settings' ? (
                  <SettingsWindow onReplayTour={() => setTourNonce((n) => n + 1)} />
                ) : (
                  renderWindow(win.id, onOpenImage, openWindow, closeWindow, visited, section)
                )}
              </Suspense>
            </ErrorBoundary>
          </MacWindow>
        );
      })}

      {/* Icons being dragged float over the windows on a layer of their own;
          the rest of the desktop stays under the windows. The originals keep
          the pointer capture, invisible, underneath. */}
      {draggingIds.size > 0 && (
        <div
          className={[
            'desktop-icons-layer',
            'desktop-icon-drag-layer',
            compactIcons && 'desktop-icons-layer--ios',
          ]
            .filter(Boolean)
            .join(' ')}
          aria-hidden
        >
          {DESKTOP_ICONS.filter((ic) => draggingIds.has(ic.id)).map((ic) => (
            <div
              key={ic.id}
              className={`desktop-icon${selectedIcons.has(ic.id) ? ' selected' : ''}`}
              style={{ left: iconPositions[ic.id].x, top: iconPositions[ic.id].y }}
            >
              <div className="icon-art">
                {settings.theme === 'modern' ? (
                  <ModernIcon id={ic.id} className="w-full h-full" />
                ) : (
                  ic.icon
                )}
              </div>
              <div className="icon-label">{ic.id === 'settings' ? settingsTitle(settings.theme) : ic.label}</div>
            </div>
          ))}
        </div>
      )}

      {/* The modern theme's Dock; phones keep their home screen */}
      {settings.theme === 'modern' && !compactIcons && (
        <Dock openIds={openWins.map((w) => w.id)} onOpen={openWindow} />
      )}

      {lightbox && (
        <Lightbox
          src={lightbox.src}
          alt={lightbox.alt}
          onClose={() => setLightbox(null)}
        />
      )}

      {/* The AndyAI tour plays only when asked for (Replay Tour in the Apple
          menu or Settings). It starts its clock on mount, so it also waits
          for the landing. */}
      {!live || tourNonce === 0 ? null : compactIcons ? (
        <ShadowOrb
          key={tourNonce}
          viewport={viewport}
          iconPositions={phone ? phone.positions : iconPositions}
          replay={tourNonce > 0}
          // Deep-linked boot: the orb narrates without pressing anything, so
          // the tour never navigates the visitor away from shared content.
          passive={initialWindow !== undefined && initialWindow !== 'readme'}
          onSelectIcons={(ids) => setSelectedIcons(new Set(ids))}
          onOpenWindow={openWindow}
          onCloseWindow={closeWindow}
          onHome={goHome}
        />
      ) : (
        <ShadowUser
          key={tourNonce}
          viewport={viewport}
          iconPositions={iconPositions}
          replay={tourNonce > 0}
          onMarquee={setGhostMarquee}
          onSelectIcons={(ids) => setSelectedIcons(new Set(ids))}
          onMoveIcon={(id, pos) =>
            setIconPositions((prev) => ({ ...prev, [id]: pos }))
          }
          onOpenWindow={openWindow}
          onCloseWindow={closeWindow}
        />
      )}

      <Screensaver />
    </div>
  );
}

function renderWindow(
  id: WindowId,
  onOpenImage: (src: string, alt: string) => void,
  onOpenWindow: (id: WindowId) => void,
  onCloseWindow: (id: WindowId) => void,
  visited: Set<WindowId>,
  section: OpenRequest | null,
): React.ReactNode {
  /* Dynamic document windows: project case studies and writing readers */
  const projectSlug = projectSlugFromWindowId(id);
  if (projectSlug !== null) {
    const project = getProject(projectSlug);
    return project ? (
      <ProjectWindow
        project={project}
        onOpenImage={onOpenImage}
        onOpenWindow={onOpenWindow}
      />
    ) : null;
  }
  const writingSlug = writingSlugFromWindowId(id);
  if (writingSlug !== null) {
    const writing = getWriting(writingSlug);
    return writing ? <WritingReaderWindow writing={writing} /> : null;
  }

  switch (id) {
    case 'readme':
      return <ReadMeWindow onOpenWindow={onOpenWindow} visited={visited} />;
    case 'projects':
      return <ProjectsWindow onOpenWindow={onOpenWindow} />;
    case 'fun':
      return <FunWindow onOpenImage={onOpenImage} section={section?.id === id ? section : null} />;
    case 'about':
      return <AboutWindow onOpenImage={onOpenImage} section={section?.id === id ? section : null} />;
    case 'resume':
      return <ResumeWindow />;
    case 'chess':
      return <ChessWindow />;
    case 'paint':
      return <PaintWindow />;
    case 'andywrite':
      return <AndyWriteWindow />;
    case 'writings':
      return <WritingsWindow onOpenWindow={onOpenWindow} />;
    case 'terminal':
      return (
        <TerminalWindow
          onOpenWindow={onOpenWindow}
          onClose={() => onCloseWindow('terminal')}
        />
      );
    case 'music':
      return <MusicWindow />;
    case 'puzzle':
      return <PuzzleWindow />;
    case 'calc':
      return <CalculatorWindow />;
    case 'apps':
      return <AppsWindow onOpenWindow={onOpenWindow} />;
    case 'asteroids':
      return <AsteroidsWindow />;
    case 'campus':
      return (
        <CampusBoot>
          <Suspense fallback={null}>
            <CampusWindow onOpenWindow={onOpenWindow} />
          </Suspense>
        </CampusBoot>
      );
    case 'derby':
      return (
        <Suspense fallback={<p className="campus-loading">Rolling out the karts…</p>}>
          <DerbyWindow />
        </Suspense>
      );
    case 'aboutmac':
      return <AboutMacContent />;
    case 'trash':
      return <TrashWindow />;
    case 'dropguard':
      return <DropGuardContent />;
    default:
      return null;
  }
}

function AboutMacContent() {
  return (
    <>
      <div className="win-h">Macintosh</div>
      <p>System Software 1.0</p>
      <p>Total Memory&nbsp;&nbsp;128 K</p>
      <hr className="mac-rule" />
      <p className="win-meta">
        Andy Xu's portfolio, reimagined as a 1984 Macintosh. Built with React,
        TypeScript and Vite.
      </p>
    </>
  );
}

function DropGuardContent() {
  return (
    <p style={{ margin: 0 }}>
      Don&apos;t do that, I didn&apos;t think that far yet.
    </p>
  );
}
