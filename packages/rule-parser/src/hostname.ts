/** Hostname helpers shared by the network, cosmetic and hosts-file parsers. */

const LABELS = /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/;
// eslint-disable-next-line no-control-regex
const ASCII_ONLY = /^[\x00-\x7f]*$/;
/** `[::1]`: IPv6 literals as they appear in URLs. */
const IPV6_LITERAL = /^\[[0-9a-f:.]+\]$/;
const ENTITY = /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.\*$/;

/**
 * Lowercases, strips one trailing dot and converts internationalised names to
 * punycode (requests carry punycode). Returns null for anything that is not a
 * plausible hostname.
 */
export function normalizeHostname(input: string): string | null {
  let h = input.toLowerCase();
  if (h.endsWith('.')) h = h.slice(0, -1);
  if (h.length === 0 || h.length > 253) return null;
  if (LABELS.test(h) || IPV6_LITERAL.test(h)) return h;
  if (ASCII_ONLY.test(h)) return null;
  try {
    const converted = new URL(`http://${h}/`).hostname;
    return LABELS.test(converted) ? converted : null;
  } catch {
    return null;
  }
}

/** `example.*`: matches example.com, example.co.uk, ... (the "entity" form). */
export function normalizeEntity(input: string): string | null {
  const h = input.toLowerCase();
  return ENTITY.test(h) ? h : null;
}

/** Hostname or entity; null when neither. */
export function normalizeDomainEntry(input: string): string | null {
  return input.endsWith('.*') ? normalizeEntity(input) : normalizeHostname(input);
}
