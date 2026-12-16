/**
 * Anti-adblock wall detection (best effort, top frame, once per page).
 *
 * Looks for short visible-text messages that ask the reader to turn off the ad
 * blocker ("Ad blocker detected", "Please disable your ad blocker"). Long text
 * (an article about ad blockers) does not count. The result only feeds the
 * popup's "This site may be broken" hint; NoAd does not change the page for it.
 */

/** Text nodes longer than this are prose, not a wall message. */
const MAX_MESSAGE_CHARS = 400;

const AD_BLOCK = String.raw`(?:ad[\s-]?block(?:er|ing)?s?|ad[\s-]?blocking (?:software|extension)|bloqueur(?:s)? de pub(?:licités?)?|werbe[\s-]?blocker|adblocker|bloqueador(?:es)? de anuncios|blocco (?:degli )?annunci)`;

/** Built on first use: most pages never need them, and compiling them costs time. */
let patterns: readonly RegExp[] | null = null;
const PATTERNS = (): readonly RegExp[] =>
  (patterns ??= [
    new RegExp(
      String.raw`${AD_BLOCK}\s+(?:has been |was |is )?(?:detected|erkannt|détecté|detectado|rilevato)`,
      'i',
    ),
    new RegExp(
      String.raw`(?:detected|we(?:'ve| have) noticed|we noticed|looks like|seems? (?:like|that)) .{0,40}${AD_BLOCK}`,
      'i',
    ),
    new RegExp(
      String.raw`(?:disable|turn off|deactivate|pause|switch off|whitelist|allowlist|désactive[zr]?|deaktivieren|desactiva|disattiva)\s+(?:your |the |votre |ihren? |tu |il )?${AD_BLOCK}`,
      'i',
    ),
    new RegExp(String.raw`${AD_BLOCK}\s+(?:deaktivieren|désactiver)`, 'i'),
    new RegExp(
      String.raw`(?:whitelist|allowlist|add) (?:us|our (?:site|website)|this (?:site|website)) (?:in|to|on) (?:your |the )?${AD_BLOCK}`,
      'i',
    ),
    new RegExp(String.raw`(?:you(?:'re| are)|while) (?:using|running) an? ${AD_BLOCK}`, 'i'),
  ]);

/**
 * Text nodes with a "blocker" word (blocker, bloqueur, blocco, ...; every
 * pattern needs one), outside scripts and styles. One native query: no
 * script runs per node, so ordinary pages cost almost nothing.
 */
const CANDIDATES = `//body//text()[contains(translate(., 'BLO', 'blo'), 'blo')][not(ancestor::script or ancestor::style or ancestor::noscript or ancestor::template or ancestor::textarea or ancestor::pre or ancestor::code)]`;
/** Candidate text nodes checked per page, at most. */
const MAX_CANDIDATES = 50;

/** Does one short text look like an anti-adblock message? */
export function isAntiAdblockText(text: string): boolean {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length < 8 || t.length > MAX_MESSAGE_CHARS) return false;
  return PATTERNS().some((p) => p.test(t));
}

/** True when the page shows a short message that asks to turn off the ad blocker. */
export function detectsAntiAdblock(doc: Document): boolean {
  if (!doc.body || typeof doc.evaluate !== 'function') return false;
  let found: XPathResult;
  try {
    found = doc.evaluate(CANDIDATES, doc, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
  } catch {
    return false;
  }
  const n = Math.min(found.snapshotLength, MAX_CANDIDATES);
  for (let i = 0; i < n; i++) {
    const node = found.snapshotItem(i);
    // A message is often split over <b>, <a>, ...: try the node's element and its parent.
    for (let el = node?.parentElement ?? null, up = 0; el !== null && up < 2; el = el.parentElement, up++) {
      if (isAntiAdblockText(el.textContent ?? '') && !hidden(el)) return true;
    }
  }
  return false;
}

/** Hidden by NoAd's own cosmetic filters or by the page (no layout read for the common case). */
function hidden(el: Element | null): boolean {
  if (el === null) return true;
  if (el.closest('[hidden],[aria-hidden="true"]')) return true;
  const view = el.ownerDocument.defaultView;
  if (!view) return false;
  const s = view.getComputedStyle(el);
  return s.display === 'none' || s.visibility === 'hidden';
}
