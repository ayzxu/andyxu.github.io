/* peopleFiles — the two files the campus's people are made from, fetched once.

   They are 2.7 MB between them and the player's own body is in there, so the
   desktop starts them coming alongside the campus's code (see Desktop.tsx)
   instead of after it has arrived and drawn its first frame. Kept apart from
   humans.ts so asking for them doesn't pull in three.js. */

let files: Promise<[ArrayBuffer, Blob]> | null = null;

async function get(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res;
}

/** The figures' geometry (gzipped) and their texture atlas */
export function fetchPeople(): Promise<[ArrayBuffer, Blob]> {
  const base = import.meta.env.BASE_URL;
  files ??= Promise.all([
    get(`${base}campus/people.bin.gz`).then((r) => r.arrayBuffer()),
    get(`${base}campus/people.webp`).then((r) => r.blob()),
  ]);
  return files;
}

/** Start them coming, ahead of whoever will ask (failing is theirs to handle) */
export function warmPeople(): void {
  fetchPeople().catch(() => {});
}
