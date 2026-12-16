/** Network-filter suggestions for the element picker (no parser: the page script imports this). */

/** `||host/path` for a resource URL (query and fragment dropped), or null. */
export function networkFilterFor(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const path = u.pathname === '/' ? '^' : u.pathname;
    return `||${u.hostname}${path}`;
  } catch {
    return null;
  }
}
