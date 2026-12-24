/* safeLink — checks an address that came from somewhere else (an API's
   answer, a published file) before it's put in a link or fetched: it has to
   be https, on a host it's expected to be on, and nothing odd besides. */

/** The address, if it's https on one of these hosts; or null. */
export function httpsOn(value: unknown, hosts: ReadonlySet<string>): URL | null {
  if (typeof value !== 'string' || value.length > 500) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !hosts.has(url.hostname)) return null;
    if (url.username || url.password || url.port) return null;
    return url;
  } catch {
    return null;
  }
}
