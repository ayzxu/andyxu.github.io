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
import bgGoldenGateFog from '../assets/backgrounds/golden-gate-fog.webp';
import bgTheCut from '../assets/backgrounds/cmu-the-cut.webp';
import bgTwinPeaks from '../assets/backgrounds/sf-twin-peaks.webp';
import bgFromCathedral from '../assets/backgrounds/cmu-from-cathedral.webp';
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
  /** Someone else's photo, used under its licence (resized and compressed
      from the original): who took it, the licence, and its page on
      Wikimedia Commons. Settings shows these; see backgrounds/CREDITS.md. */
  credit?: { by: string; licence: string; url: string };
};

const COMMONS = 'https://commons.wikimedia.org/wiki/File:';

export const WALLPAPERS: Wallpaper[] = [
  { src: desktopBg1, focus: '50% 50%', tint: '#798669', label: 'Graduation on the lawn', menu: 'light', dock: 'dark' },
  {
    src: bgGoldenGateFog,
    focus: '42% 50%',
    tint: '#616693',
    label: 'Golden Gate Bridge in the fog',
    menu: 'light',
    dock: 'dark',
    credit: { by: 'Frank Schulenburg', licence: 'CC BY-SA 3.0', url: `${COMMONS}The_Bridge_(August_2013).jpg` },
  },
  { src: desktopBg2, focus: '50% 50%', tint: '#5d7050', label: 'Grads on the grass', menu: 'mid', dock: 'dark' },
  { src: bgBeachNight, focus: '50% 40%', tint: '#292725', label: 'Beach at night', menu: 'dark', dock: 'dark' },
  { src: desktopBg3, focus: '50% 50%', tint: '#667b64', label: 'Carnegie Mellon campus', menu: 'light', dock: 'dark' },
  { src: bgBayBridgeNight, focus: '50% 60%', tint: '#161513', label: 'Bay Bridge at night', menu: 'dark', dock: 'dark' },
  { src: desktopBg4, focus: '50% 50%', tint: '#6c8bb3', label: 'Parasailing at the beach', menu: 'mid', dock: 'light' },
  { src: bgBayBridgePier, focus: '50% 55%', tint: '#8294af', label: 'Bay Bridge from the pier', menu: 'light', dock: 'dark' },
  { src: desktopBg5, focus: '50% 50%', tint: '#7f7c75', label: 'Temple in Japan', menu: 'light', dock: 'mid' },
  { src: bgFriendsNight, focus: '50% 50%', tint: '#3b2d24', label: 'Friends at night', menu: 'dark', dock: 'dark' },
  {
    src: bgTheCut,
    focus: '50% 60%',
    tint: '#6d6e6a',
    label: 'The Cut at dusk, Carnegie Mellon',
    menu: 'mid',
    dock: 'dark',
    credit: { by: 'Sdkb', licence: 'CC BY-SA 4.0', url: `${COMMONS}The_Cut,_Carnegie_Mellon_University.jpg` },
  },
  {
    src: bgTwinPeaks,
    focus: '55% 50%',
    tint: '#635a64',
    label: 'San Francisco from Twin Peaks',
    menu: 'mid',
    dock: 'dark',
    credit: { by: 'King of Hearts', licence: 'CC BY-SA 3.0', url: `${COMMONS}San_Francisco_from_Twin_Peaks_September_2013_panorama_5_edit.jpg` },
  },
  {
    src: bgFromCathedral,
    focus: '50% 50%',
    tint: '#6a6b65',
    label: 'Carnegie Mellon from the Cathedral of Learning',
    menu: 'light',
    dock: 'dark',
    credit: { by: 'Dllu', licence: 'CC BY-SA 4.0', url: `${COMMONS}Carnegie_Mellon_University_as_seen_from_the_Cathedral_of_Learning.jpg` },
  },
];
