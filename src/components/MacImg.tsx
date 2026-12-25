/* MacImg — an <img> that shows a classic 50%-dither "loading" fill until the
   bitmap arrives. Lazy-loaded photos otherwise render as empty bordered boxes
   for a beat, which reads as broken; a dithered gray pane reads as a 1984 Mac
   politely thinking. The fill is removed on load (not just painted over) so
   images with transparency stay clean.

   The dither only marches while the image is on screen. A lazy thumbnail
   scrolled out of sight in a window may never load, and a march nobody can
   see still restyles and repaints it every frame for as long as the page is
   open. */

import { useEffect, useRef, useState } from 'react';

type MacImgProps = React.ImgHTMLAttributes<HTMLImageElement>;

export default function MacImg({ className, onLoad, ...rest }: MacImgProps) {
  const ref = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  /* Without IntersectionObserver there's no way to tell, so march as before. */
  const [inView, setInView] = useState(
    () => typeof IntersectionObserver === 'undefined',
  );

  /* Cached images can be complete before React attaches onLoad — check once
     on mount so they never flash the placeholder. */
  useEffect(() => {
    const img = ref.current;
    if (img?.complete && img.naturalWidth > 0) setLoaded(true);
  }, []);

  /* Watch whether the image is on screen until it loads. With no root given,
     the observer also counts a window's scroll area clipping it as hidden. */
  useEffect(() => {
    const img = ref.current;
    if (loaded || !img || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      setInView(entries[entries.length - 1].isIntersecting);
    });
    io.observe(img);
    return () => io.disconnect();
  }, [loaded]);

  return (
    <img
      ref={ref}
      {...rest}
      data-in-view={!loaded && inView ? '' : undefined}
      className={[className, !loaded && 'img-loading']
        .filter(Boolean)
        .join(' ')}
      onLoad={(e) => {
        setLoaded(true);
        onLoad?.(e);
      }}
    />
  );
}
