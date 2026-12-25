/* topTracks — loads Andy's current top 10 from public/data/top-tracks.json,
   which is refreshed on a schedule by GitHub Actions (see
   tools/spotify-data/). Kept tiny and defensive: any missing/malformed field
   yields null so the Music window can fall back to its built-in list and never
   render a broken row. */

import { httpsOn } from './safeLink';

export type TopTrack = {
  title: string;
  artist: string;
  album: string;
  /** display duration, mm:ss */
  time: string;
  /** canonical Spotify track URL, when known */
  url?: string;
};

/* Built-in fallback: the live list comes from public/data/top-tracks.json,
   refreshed on a schedule by GitHub Actions (see tools/spotify-data/). This
   list is only used if that fetch fails, so there are always songs. */
export const FALLBACK_TRACKS: TopTrack[] = [
  { title: "DON'T BELIEVE IT", artist: 'John Summit, Absolutely', album: 'CTRL ESCAPE', time: '3:07' },
  { title: 'Where You Are', artist: 'John Summit, HAYLA', album: 'Comfort In Chaos', time: '3:56' },
  { title: 'how2fly', artist: 'ISOxo', album: 'kidsgonemad!', time: '4:01' },
  { title: 'Whisper My Name', artist: 'Drake', album: 'ICEMAN', time: '3:42' },
  { title: 'Go Back (feat. Julia Church)', artist: 'John Summit, Sub Focus, Julia Church', album: 'Comfort In Chaos', time: '3:40' },
  { title: 'Shiver', artist: 'John Summit, HAYLA', album: 'Comfort In Chaos', time: '3:54' },
  { title: 'End of Line', artist: 'Daft Punk', album: 'TRON: Legacy', time: '2:36' },
  { title: 'New Light', artist: 'John Mayer', album: 'Sob Rock', time: '3:37' },
  { title: "The Man Who Can't Be Moved", artist: 'The Script', album: 'The Script', time: '4:01' },
  { title: 'Delilah (pull me out of this)', artist: 'Fred again.., Delilah Montagu', album: 'Actual Life 3', time: '4:10' },
];

const SPOTIFY_HOSTS = new Set(['open.spotify.com']);

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Coerce one raw record into a TopTrack, or null if it isn't usable. */
function toTrack(raw: unknown): TopTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const title = str(r.title).trim();
  if (!title) return null; // a row with no title is useless
  return {
    title,
    artist: str(r.artist),
    album: str(r.album),
    time: str(r.time) || '0:00',
    url: httpsOn(r.url, SPOTIFY_HOSTS)?.toString(),
  };
}

/** Fetch the published top-tracks JSON. Resolves null on any failure so the
    caller can keep its fallback list. */
export async function loadTopTracks(): Promise<TopTrack[] | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/top-tracks.json`, {
      cache: 'no-cache',
    });
    if (!res.ok) return null;
    const data: unknown = await res.json();
    const rawList = (data as { tracks?: unknown })?.tracks;
    if (!Array.isArray(rawList)) return null;
    const tracks = rawList
      .map(toTrack)
      .filter((t): t is TopTrack => t !== null);
    return tracks.length > 0 ? tracks : null;
  } catch {
    return null;
  }
}
