/**
 * Cheap checks that a download is a filter list at all, before it is parsed:
 * error pages, JSON, binaries and other documents served under a list URL are
 * rejected here, not counted as "lines the parser dropped".
 */

export type SniffFailure = 'empty' | 'html' | 'json' | 'binary';

export interface SniffResult {
  ok: boolean;
  reason?: SniffFailure;
  detail?: string;
}

const HTML_START = /^(?:<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>]|<\?xml)/i;

export function sniffListText(text: string): SniffResult {
  const body = text.replace(/^\uFEFF/, '');
  const head = body.slice(0, 4096).trimStart();
  if (head.length === 0) return { ok: false, reason: 'empty', detail: 'The download is empty.' };
  if (HTML_START.test(head)) return { ok: false, reason: 'html', detail: 'The server sent a web page.' };
  if (/^\{\s*"/.test(head)) return { ok: false, reason: 'json', detail: 'The server sent JSON.' };
  // NUL and other C0 controls (besides tab, LF, CR, FF) do not occur in text lists.
  const sample = body.slice(0, 65_536);
  let controls = 0;
  for (let i = 0; i < sample.length; i++) {
    const c = sample.charCodeAt(i);
    if (c === 0) return { ok: false, reason: 'binary', detail: 'The download contains NUL bytes.' };
    if (c < 32 && c !== 9 && c !== 10 && c !== 13 && c !== 12) controls++;
  }
  if (controls > sample.length / 100) {
    return { ok: false, reason: 'binary', detail: 'The download looks binary.' };
  }
  return { ok: true };
}
