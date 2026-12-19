/* address — what the address bar says.

   The site is one page: the path only records which window is on top, so a
   link can be shared and a reload comes back to the same place. Nothing
   listens for it changing, so there is no router; the path is rewritten in
   place (never pushed, so Back still leaves the site). */

/** Show `path` in the address bar, in place of the current entry */
export function replacePath(path: string): void {
  if (window.location.pathname === path && !window.location.search) return;
  try {
    window.history.replaceState(null, '', path);
  } catch {
    /* Safari refuses more than 100 rewrites in 30 s; the next one lands */
  }
}
