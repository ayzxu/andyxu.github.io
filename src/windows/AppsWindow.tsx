/* AppsWindow — the Apps folder, Finder's Applications: every app that isn't
   on the desktop, sorted by name, so the desktop and the phone's home screen
   stay uncluttered. (Calculator and Puzzle are desk accessories in the Apple
   menu, where System 1 kept them.) */

import {
  AndyWriteIcon,
  AsteroidsIcon,
  MusicIcon,
  PaintIcon,
  SettingsIcon,
  TerminalIcon,
} from '../components/PixelIcons';
import { ModernIcon, type ModernIconId } from '../components/ModernIcons';
import {
  APPS_FOLDER,
  WINDOW_META,
  type StaticWindowId,
  type WindowId,
} from '../components/windowConfig';
import { settingsTitle, useSettings } from '../lib/settings';

type AppsWindowProps = {
  onOpenWindow: (id: WindowId) => void;
};

/* The classic icon for each app in the folder (APPS_FOLDER in windowConfig) */
const APP_ICONS: Partial<Record<StaticWindowId, React.ReactNode>> = {
  music: <MusicIcon className="folder-app-glyph" />,
  andywrite: <AndyWriteIcon className="folder-app-glyph" />,
  asteroids: <AsteroidsIcon className="folder-app-glyph" />,
  terminal: <TerminalIcon className="folder-app-glyph" />,
  paint: <PaintIcon className="folder-app-glyph" />,
  settings: <SettingsIcon className="folder-app-glyph" />,
};

export default function AppsWindow({ onOpenWindow }: AppsWindowProps) {
  const { theme } = useSettings();
  return (
    <>
      <p className="win-meta" style={{ marginTop: 0 }}>
        {APPS_FOLDER.length} items
      </p>
      <div className="folder-app-row">
        {APPS_FOLDER.map((id) => (
          <button
            key={id}
            type="button"
            className="folder-app"
            data-app={id}
            onClick={() => onOpenWindow(id)}
          >
            <span className="folder-app-icon">
              {theme === 'modern' ? (
                <ModernIcon id={id as ModernIconId} className="folder-app-glyph" />
              ) : (
                APP_ICONS[id]
              )}
            </span>
            <span className="folder-app-label">
              {id === 'settings' ? settingsTitle(theme) : WINDOW_META[id].title}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
