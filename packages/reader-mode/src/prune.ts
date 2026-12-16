/**
 * Pre-pruned clone (ADR-0006): Readability runs on a copy of the page with
 * hidden elements (cosmetic filters, closed menus, modals) and page chrome
 * already removed. The live page is only read.
 */

/** Elements that are never article text. */
const CHROME_SELECTOR = [
  'script',
  'style',
  'noscript',
  'template',
  'iframe',
  'object',
  'embed',
  'canvas',
  'nav',
  'aside',
  'dialog',
  'form',
  'button',
  'input',
  'select',
  'textarea',
  '[role="navigation"]',
  '[role="banner"]',
  '[role="complementary"]',
  '[role="contentinfo"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="search"]',
  '[aria-hidden="true"]',
  '[hidden]',
].join(',');

/** Ad slots that sit inside article text (cosmetic filters remove most of them first). */
const AD_SELECTOR = [
  'amp-ad',
  'amp-embed',
  'amp-sticky-ad',
  'ins.adsbygoogle',
  '[id^="div-gpt-ad"]',
  '[class~="ad"]',
  '[class~="ads"]',
  '[class*="ad-slot"]',
  '[class*="ad-container"]',
  '[class*="ad-wrapper"]',
  '[class*="advert"]',
  '[class*="sponsor"]',
  '[data-ad-slot]',
].join(',');

/** Big text blocks under these elements are kept: odd sites mark up the article itself this way. */
const KEEP_TEXT = 2500;

/** Decides whether a live element is hidden (computed style). */
export type HiddenCheck = (el: Element) => boolean;

/** In a browser: hidden by CSS (display or visibility), which covers cosmetic filters. */
export function cssHidden(win: Window): HiddenCheck {
  return (el) => {
    const s = win.getComputedStyle(el);
    return s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse';
  };
}

/**
 * Clones the document and removes, from the clone, every element the live
 * page hides and every chrome element. The two trees are walked in parallel,
 * so the live document is never changed.
 */
export function prunedClone(doc: Document, isHidden?: HiddenCheck): Document {
  const clone = doc.cloneNode(true) as Document;
  if (isHidden && doc.body && clone.body) {
    const doomed: Element[] = [];
    const walk = (live: Element, copy: Element) => {
      let l = live.firstElementChild;
      let c = copy.firstElementChild;
      while (l && c) {
        if (isHidden(l)) doomed.push(c);
        else walk(l, c);
        l = l.nextElementSibling;
        c = c.nextElementSibling;
      }
    };
    walk(doc.body, clone.body);
    for (const el of doomed) el.remove();
  }
  // AMP images carry their source as attributes; make them plain images before <noscript> goes.
  for (const amp of clone.querySelectorAll('amp-img')) {
    const img = clone.createElement('img');
    for (const name of ['src', 'srcset', 'alt', 'width', 'height']) {
      const v = amp.getAttribute(name);
      if (v !== null) img.setAttribute(name, v);
    }
    amp.replaceWith(img);
  }
  for (const el of clone.querySelectorAll(CHROME_SELECTOR)) {
    if ((el.localName === 'aside' || el.localName === 'form') && (el.textContent?.length ?? 0) > KEEP_TEXT)
      continue;
    el.remove();
  }
  for (const el of clone.querySelectorAll(AD_SELECTOR)) {
    if ((el.textContent?.length ?? 0) > KEEP_TEXT || el.localName === 'body' || el.localName === 'html')
      continue;
    el.remove();
  }
  return clone;
}
