/**
 * Clean copied links (NoAd's own script world, document start): when you copy
 * text that is a single web address, the tracking parameters NoAd's URL
 * cleaning removes (utm_*, gclid, fbclid…) are taken out of the copy.
 *
 * Not covered: "Copy link address" from the browser's menu (no page event)
 * and a site's own share buttons.
 */
import { TRACKING_PARAMS } from '@noad/catalog/tracking-params';

(() => {
  const names = new Set(TRACKING_PARAMS.map((p) => p.toLowerCase()));
  /** The address without tracking parameters, or null when nothing changes. */
  const clean = (text: string): string | null => {
    const t = text.trim();
    if (!/^https?:\/\/\S+$/i.test(t)) return null;
    let url: URL;
    try {
      url = new URL(t);
    } catch {
      return null;
    }
    const keys = [...url.searchParams.keys()];
    const drop = keys.filter((k) => names.has(k.toLowerCase()));
    if (drop.length === 0) return null;
    for (const k of drop) url.searchParams.delete(k);
    let out = url.href;
    if (url.search === '' && out.endsWith('?')) out = out.slice(0, -1);
    return out;
  };

  addEventListener(
    'copy',
    (e) => {
      if (!e.clipboardData) return;
      const field = document.activeElement;
      const text =
        field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
          ? field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0)
          : (document.getSelection()?.toString() ?? '');
      const cleaned = clean(text);
      if (cleaned === null) return;
      e.clipboardData.setData('text/plain', cleaned);
      e.preventDefault();
    },
    true,
  );
})();
