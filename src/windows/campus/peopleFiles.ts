/* peopleFiles — the two files the campus's people are made from, fetched once.

   They are 2.7 MB between them and the player's own body is in there, so the
   desktop starts them coming alongside the campus's code (see Desktop.tsx)
   instead of after it has arrived and drawn its first frame. Kept apart from
   humans.ts so asking for them doesn't pull in three.js.

   Your own body is worth trying for more than once: a file that doesn't come
   is asked for again, and a failure is never kept. */

let files: Promise<[ArrayBuffer, Blob]> | null = null;

/** How long to wait before asking again, each time (ms) */
export const AGAIN = [400, 1500, 4000];

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** A file's bytes. (As a buffer, never `blob()`: Chrome fails to read a response
    as a blob while the page's own preload of it is still coming in, which on
    anything but the fastest connection it is) */
async function get(url: string): Promise<ArrayBuffer> {
  for (let go = 0; ; go++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      return await res.arrayBuffer();
    } catch (err) {
      if (go >= AGAIN.length) throw err;
      await wait(AGAIN[go]);
    }
  }
}

/** The figures' geometry (gzipped) and their texture atlas */
export function fetchPeople(): Promise<[ArrayBuffer, Blob]> {
  if (files) return files;
  const base = import.meta.env.BASE_URL;
  const asked: Promise<[ArrayBuffer, Blob]> = Promise.all([get(`${base}campus/people.bin.gz`), get(`${base}campus/people.webp`).then((b) => new Blob([b], { type: 'image/webp' }))]);
  files = asked;
  // (so the next to ask starts afresh)
  asked.catch(() => {
    if (files === asked) files = null;
  });
  return asked;
}

/** Start them coming, ahead of whoever will ask (failing is theirs to handle) */
export function warmPeople(): void {
  fetchPeople().catch(() => {});
}
