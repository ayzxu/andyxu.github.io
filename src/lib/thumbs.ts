/* thumbs — the small copy of a photo, for showing it as a thumbnail.

   Thumbnails are at most 320 × 240 CSS pixels, but the photos behind them
   run to 1920 × 2880, so opening About or Fun used to fetch several
   megabytes for pictures the size of a stamp. tools/thumbs/make_thumbs.py
   puts a 640 × 480-covering copy beside each photo (`name.thumb.webp`);
   this maps a photo's built URL to its copy's, so the data files keep
   importing the photos as before and enlarging still opens the original. */

const PHOTOS = import.meta.glob<string>('../assets/**/*.{webp,jpg,jpeg,png}', {
  eager: true,
  query: '?url',
  import: 'default',
});

const THUMB_FOR = new Map<string, string>();
for (const [path, url] of Object.entries(PHOTOS)) {
  if (path.endsWith('.thumb.webp')) continue;
  const thumb = PHOTOS[path.replace(/\.[a-z]+$/i, '.thumb.webp')];
  if (thumb) THUMB_FOR.set(url, thumb);
}

/** The thumbnail-sized copy of a photo, or the photo itself if it has none */
export function thumbFor(src: string): string {
  return THUMB_FOR.get(src) ?? src;
}
