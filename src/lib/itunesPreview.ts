/* itunesPreview — resolves real 30-second song previews via Apple's public
   iTunes Search API (no key, no auth). The API serves CORS headers
   (Access-Control-Allow-Origin: *), so we fetch it directly; a failed
   request just means no preview this time. Results are cached per track for
   the session. */

export type PreviewInfo = {
  previewUrl: string;
  trackName: string;
  artistName: string;
  /** Real full-song length, ms (for the song list's Time column) */
  trackTimeMillis: number;
};

type ItunesResult = {
  previewUrl?: string;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  trackTimeMillis?: number;
};

const REQUEST_TIMEOUT_MS = 8000;

/** Pull the results array out of an iTunes Search API payload, shape-checked. */
function extractResults(data: unknown): ItunesResult[] {
  return data &&
    typeof data === 'object' &&
    Array.isArray((data as { results?: unknown }).results)
    ? (data as { results: ItunesResult[] }).results
    : [];
}

/** Fetch search results with a plain CORS fetch (the iTunes Search API
    returns Access-Control-Allow-Origin: *). Throws on a network error or a
    non-OK response, so the caller treats it as a transient miss. */
async function fetchResults(url: string): Promise<ItunesResult[]> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`iTunes request failed (${res.status})`);
    // The API sometimes serves the JSON as text/javascript; parse leniently.
    const text = await res.text();
    return extractResults(JSON.parse(text));
  } finally {
    window.clearTimeout(timer);
  }
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ') // drop "(feat. …)" etc.
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Crude relevance score: does the result look like the song we asked for?
    The album breaks ties between recordings that share a title and artist (a
    remix or a live take on another release), so the one on the listed album
    is the one that plays and the one whose length is shown. */
function score(r: ItunesResult, title: string, artist: string, album?: string): number {
  if (!r.previewUrl) return -1;
  const t = norm(r.trackName ?? '');
  const a = norm(r.artistName ?? '');
  const wantT = norm(title);
  const wantA = norm(artist.split(',')[0]); // primary artist
  let s = 0;
  if (t === wantT) s += 4;
  else if (t.startsWith(wantT) || wantT.startsWith(t)) s += 2;
  else if (t.includes(wantT) || wantT.includes(t)) s += 1;
  if (a.includes(wantA) || wantA.includes(a)) s += 3;
  const wantAlbum = norm(album ?? '');
  const al = norm(r.collectionName ?? '');
  // iTunes often adds a subtitle: "TRON: Legacy (Original Motion Picture…)"
  if (wantAlbum && (al === wantAlbum || al.startsWith(wantAlbum))) s += 2;
  return s;
}

const cache = new Map<string, Promise<PreviewInfo | null>>();

/** Find the best preview for a song. Resolves null when nothing matches. */
export function findPreview(
  title: string,
  artist: string,
  album?: string,
): Promise<PreviewInfo | null> {
  const key = `${title}::${artist}::${album ?? ''}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const term = encodeURIComponent(`${norm(title)} ${norm(artist.split(',')[0])}`);
  const url = `https://itunes.apple.com/search?term=${term}&media=music&entity=song&limit=8`;

  const p = fetchResults(url)
    .then((results) => {
      let best: ItunesResult | null = null;
      let bestScore = 0;
      for (const r of results) {
        const s = score(r, title, artist, album);
        if (s > bestScore) {
          best = r;
          bestScore = s;
        }
      }
      if (!best?.previewUrl) return null;
      return {
        previewUrl: best.previewUrl,
        trackName: best.trackName ?? title,
        artistName: best.artistName ?? artist,
        trackTimeMillis: best.trackTimeMillis ?? 0,
      };
    })
    .catch(() => {
      cache.delete(key); // transient failure — allow a retry
      return null;
    });

  cache.set(key, p);
  return p;
}
