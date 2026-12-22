/**
 * `$urlskip`: the address a tracking redirect would send you to, read from
 * the redirect's own address, so the redirect itself is never loaded. Same
 * steps and rules as uBlock Origin's `urlSkip` (vendor/ublock/src/js/urlskip.js):
 *
 * - `?name`: the value of query parameter `name`
 * - `&i`: the name of the i-th query parameter (1-based)
 * - `#`: the hash
 * - `/regex/`: the first capture group
 * - `+https`: put `https://` in front
 * - `-base64`, `-safebase64`, `-uricomponent`: decode
 * - `-blocked`: also skip when another rule blocks the redirect
 *
 * A failed or unknown step stops; the result must be an http(s) address.
 */

const DECODERS = new Set(['-base64', '-safebase64', '-uricomponent', '-blocked', '+https', '#']);

/** The steps of a `$urlskip=` value, or an error. Regex safety is checked by the parser. */
export function parseUrlSkipSteps(value: string): { steps: string[] } | { error: string } {
  const steps = value.trim().split(/\s+/).filter(Boolean);
  if (steps.length === 0) return { error: 'no steps' };
  for (const s of steps) {
    if (DECODERS.has(s)) continue;
    if (/^\?[^\s]+$/.test(s)) continue;
    if (/^&[1-9]\d{0,2}$/.test(s)) continue;
    if (s.length > 2 && s.startsWith('/') && s.endsWith('/')) {
      try {
        new RegExp(s.slice(1, -1));
      } catch {
        return { error: `invalid regex ${s}` };
      }
      continue;
    }
    return { error: `unknown step ${s}` };
  }
  return { steps };
}

function atobSafe(s: string): string {
  return atob(s.replace(/[-_]/g, (c) => (c === '-' ? '+' : '/')));
}

/** Whether the steps allow skipping a redirect that another rule blocks. */
export function urlSkipsBlocked(steps: readonly string[]): boolean {
  return steps.includes('-blocked');
}

/** The target address, or null. `blocked`: another rule blocks `url`. */
export function applyUrlSkip(url: string, steps: readonly string[], blocked = false): string | null {
  try {
    let out = url;
    for (const step of steps) {
      const input = out;
      if (step === '#') {
        const pos = input.indexOf('#');
        out = pos === -1 ? '' : input.slice(pos + 1);
      } else if (step.startsWith('&')) {
        const i = Number(step.slice(1)) - 1;
        const keys = [...new URL(input).searchParams.keys()];
        if (!(i >= 0 && i < keys.length)) return null;
        out = keys[i]!;
      } else if (step === '+https') {
        const s = input.replace(/^https?:\/\//, '');
        if (/^[\w-]+:\/\//.test(s)) return null;
        out = `https://${s}`;
      } else if (step === '-base64') out = atob(input);
      else if (step === '-safebase64') out = atobSafe(input);
      else if (step === '-uricomponent') out = decodeURIComponent(input);
      else if (step === '-blocked') continue;
      else if (step.startsWith('/')) {
        const m = new RegExp(step.slice(1, -1)).exec(input);
        if (m === null || m.length <= 1 || m[1] === undefined) return null;
        out = m[1];
      } else if (step.startsWith('?')) {
        const v = new URL(input).searchParams.get(step.slice(1));
        if (v === null) return null;
        out = v.replace(/ /g, '%20');
      } else return null;
    }
    const final = new URL(out);
    if (final.protocol !== 'https:' && final.protocol !== 'http:') return null;
    if (blocked && !urlSkipsBlocked(steps)) return null;
    return final.href;
  } catch {
    return null;
  }
}
