/* wallpapers — the desktop photos, shared by the Desktop (which shows them)
   and Settings (which picks one or shuffles them).

   Portrait photos are cropped by a landscape desktop to about their middle
   half; `focus` is the background-position that keeps the subject (faces,
   the bridge) inside that band. The landscape originals sit centred. The two
   sets alternate so consecutive wallpapers feel different. */

import desktopBg1 from '../assets/backgrounds/bg1.webp';
import desktopBg2 from '../assets/backgrounds/bg2.webp';
import desktopBg3 from '../assets/backgrounds/bg3.webp';
import desktopBg4 from '../assets/backgrounds/bg4.webp';
import desktopBg5 from '../assets/backgrounds/bg5.webp';
import bgPond from '../assets/backgrounds/pond.webp';
import bgBeachNight from '../assets/backgrounds/beach-night.webp';
import bgBayBridgeNight from '../assets/backgrounds/bay-bridge-night.webp';
import bgBayBridgePier from '../assets/backgrounds/bay-bridge-pier.webp';
import bgFriendsNight from '../assets/backgrounds/friends-night.webp';

/** How bright the photo is where glass sits on it: under the menu bar
    (`menu`) and under the Dock (`dock`). Measured from each photo's top 6%
    and bottom 14% as a 16:10 screen crops them; the modern theme's glass and
    the text on it adapt, the way macOS does over a light or dark picture. */
export type Tone = 'light' | 'mid' | 'dark';

export type Wallpaper = {
  src: string;
  focus: string;
  label: string;
  /** The photo's average colour, shown in its place until it has loaded and
      decoded, so a late photo never leaves the screen dark */
  tint: string;
  menu: Tone;
  dock: Tone;
};

export const WALLPAPERS: Wallpaper[] = [
  { src: desktopBg1, focus: '50% 50%', tint: '#798669', label: 'Graduation on the lawn', menu: 'light', dock: 'dark' },
  { src: bgPond, focus: '50% 40%', tint: '#7c8e86', label: 'Pond', menu: 'light', dock: 'dark' },
  { src: desktopBg2, focus: '50% 50%', tint: '#5d7050', label: 'Grads on the grass', menu: 'mid', dock: 'dark' },
  { src: bgBeachNight, focus: '50% 40%', tint: '#292725', label: 'Beach at night', menu: 'dark', dock: 'dark' },
  { src: desktopBg3, focus: '50% 50%', tint: '#667b64', label: 'Carnegie Mellon campus', menu: 'light', dock: 'dark' },
  { src: bgBayBridgeNight, focus: '50% 60%', tint: '#161513', label: 'Bay Bridge at night', menu: 'dark', dock: 'dark' },
  { src: desktopBg4, focus: '50% 50%', tint: '#6c8bb3', label: 'Parasailing at the beach', menu: 'mid', dock: 'light' },
  { src: bgBayBridgePier, focus: '50% 55%', tint: '#8294af', label: 'Bay Bridge from the pier', menu: 'light', dock: 'dark' },
  { src: desktopBg5, focus: '50% 50%', tint: '#7f7c75', label: 'Temple in Japan', menu: 'light', dock: 'mid' },
  { src: bgFriendsNight, focus: '50% 50%', tint: '#3b2d24', label: 'Friends at night', menu: 'dark', dock: 'dark' },
];
