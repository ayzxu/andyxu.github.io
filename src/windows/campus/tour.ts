/* Andy's tour: a few stops on campus, each with a line about my time at
   Carnegie Mellon and, where it fits, a button that opens a window on the
   desktop (the résumé, the projects). Every fact here is one the site
   already states elsewhere (the About window, Fun, Projects). */

import type { WindowId } from '../../components/windowConfig';
import { CHESS_TABLE, LANDMARKS } from './world';

/** A stop at the chess table, which isn't a landmark */
export const TOUR_CHESS = 'The chess table';

export type TourStop = {
  /** a landmark's name, or TOUR_CHESS */
  place: string;
  title: string;
  caption: string;
  open?: { id: WindowId; label: string }[];
};

const STOPS: TourStop[] = [
  {
    place: 'The Cut',
    title: 'The Cut',
    caption:
      "Welcome to my Carnegie Mellon. I grew up in the Bay Area, came here for college and graduated in May 2026. I also scootered around campus, so there's that.",
  },
  {
    place: 'Tepper Quad',
    title: 'Tepper Quad',
    caption: 'Home of the Tepper School of Business. My degree from CMU is in Business.',
    open: [{ id: 'resume', label: 'Open Résumé' }],
  },
  {
    place: 'Gates Center',
    title: 'Gates Center',
    caption:
      "Computer science lives here, and I minored in it. These days I'm most excited about reinforcement learning and post-training.",
    open: [{ id: 'projects', label: 'Open Projects' }],
  },
  {
    place: TOUR_CHESS,
    title: 'The chess table',
    caption: 'I built a chess bot that plays like me, from my real Chess.com games. You can play it on the desktop.',
    open: [{ id: 'chess', label: 'Play my chess bot' }],
  },
  {
    place: 'The Fence',
    title: 'The Fence',
    caption: 'Students paint the Fence to announce just about anything. Walk up to it and press Paint the Fence to leave your own message.',
  },
  {
    place: 'Hamerschlag Hall',
    title: 'Hamerschlag Hall',
    caption:
      "Outside class I was President of CMU's Men's Club Volleyball team, and we were runner-up at the 2026 National Championships. Now I'm at Mercor, on the Applied AI, Forward Deployed Engineering team.",
    open: [
      { id: 'resume', label: 'Open Résumé' },
      { id: 'projects', label: 'Open Projects' },
    ],
  },
];

/** Whether a stop's place is on this map */
export function placeExists(place: string): boolean {
  return place === TOUR_CHESS ? !!CHESS_TABLE : LANDMARKS.some((l) => l.n === place);
}

/** The stops, leaving out any whose place the map doesn't have */
export const TOUR: TourStop[] = STOPS.filter((s) => placeExists(s.place));
