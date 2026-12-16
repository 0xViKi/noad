import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultReaderPrefs } from '@noad/shared-types';
import { extractArticle } from './extract.ts';
import { openOverlay, showNotice } from './overlay.ts';

const page = (file = '01-news-bees.html') => {
  const html = readFileSync(
    new URL(`../../../tests/fixtures/articles/pages/${file}`, import.meta.url),
    'utf8',
  );
  return new JSDOM(html, { url: 'https://news.example/story', pretendToBeVisual: true }).window;
};

function open(win: Window & typeof globalThis, extra: Partial<Parameters<typeof openOverlay>[2]> = {}) {
  const doc = win.document;
  const r = extractArticle(doc);
  if (!r.ok) throw new Error(r.message);
  return openOverlay(doc, r.article, {
    prefs: defaultReaderPrefs(),
    siteOnly: false,
    host: 'news.example',
    shadowMode: 'open',
    ...extra,
  });
}

const key = (target: Element, k: string) =>
  target.dispatchEvent(
    new target.ownerDocument.defaultView!.KeyboardEvent('keydown', { key: k, bubbles: true, composed: true }),
  );

afterEach(() => vi.useRealTimers());

describe('reader overlay', () => {
  it('shows the article and restores the page exactly on close', () => {
    const win = page();
    const doc = win.document;
    const before = doc.documentElement.outerHTML;
    const onClose = vi.fn();
    const o = open(win as never, { onClose });
    expect(doc.body.hasAttribute('inert')).toBe(true);
    expect(o.host.parentElement).toBe(doc.documentElement);
    const root = o.shadow!;
    expect(root.querySelector('h1.title')?.textContent).toBe('The Quiet Rise of Rooftop Beekeeping');
    expect(root.querySelector('.meta')?.textContent).toContain('Maren Holt');
    expect(root.querySelector('.content')?.textContent).toContain('Carver Street');
    expect(root.querySelector('.content')?.textContent).not.toContain('Advertisement');
    o.close();
    expect(onClose).toHaveBeenCalledOnce();
    expect(doc.documentElement.outerHTML).toBe(before);
  });

  it('keeps an inert attribute the page set itself', () => {
    const win = page();
    win.document.body.setAttribute('inert', '');
    const before = win.document.documentElement.outerHTML;
    open(win as never).close();
    expect(win.document.documentElement.outerHTML).toBe(before);
  });

  it('changes preferences from the toolbar and keys, within limits', () => {
    const win = page();
    const onPrefs = vi.fn();
    const o = open(win as never, { onPrefs });
    const root = o.shadow!;
    const frame = root.querySelector<HTMLElement>('.reader')!;
    root.querySelector<HTMLButtonElement>('button.theme-sepia')!.click();
    expect(frame.dataset['theme']).toBe('sepia');
    expect(root.querySelector('button.theme-sepia')?.getAttribute('aria-pressed')).toBe('true');
    root.querySelector<HTMLButtonElement>('button.images-none')!.click();
    expect(frame.dataset['images']).toBe('none');
    key(root.querySelector('.scroller')!, '+');
    expect(o.prefs().fontSize).toBe(20);
    expect(frame.style.getPropertyValue('--size')).toBe('20px');
    for (let i = 0; i < 40; i++) key(root.querySelector('.scroller')!, '-');
    expect(o.prefs().fontSize).toBe(12);
    const site = root.querySelector<HTMLInputElement>('input.site-only')!;
    site.click();
    expect(onPrefs).toHaveBeenLastCalledWith(
      expect.objectContaining({ theme: 'sepia', images: 'none', fontSize: 12 }),
      true,
    );
    o.close();
  });

  it('closes on Escape, after closing the settings panel first', () => {
    const win = page();
    const o = open(win as never);
    const root = o.shadow!;
    root.querySelector<HTMLButtonElement>('button.aa')!.click();
    expect(root.querySelector('.panel')?.hasAttribute('hidden')).toBe(false);
    key(root.querySelector('.scroller')!, 'Escape');
    expect(root.querySelector('.panel')?.hasAttribute('hidden')).toBe(true);
    expect(o.host.isConnected).toBe(true);
    key(root.querySelector('.scroller')!, 'Escape');
    expect(o.host.isConnected).toBe(false);
  });

  it('does not let keys reach page listeners', () => {
    const win = page();
    const seen = vi.fn();
    win.document.addEventListener('keydown', seen);
    const o = open(win as never);
    key(o.shadow!.querySelector('.scroller')!, 'j');
    expect(seen).not.toHaveBeenCalled();
    o.close();
  });

  it('sets the article language and direction', () => {
    const win = page('18-rtl-ar-market.html');
    const o = open(win as never);
    const article = o.shadow!.querySelector('article')!;
    expect(article.getAttribute('dir')).toBe('rtl');
    expect(article.getAttribute('lang')).toBe('ar');
    o.close();
  });

  it('shows a notice that removes itself', () => {
    vi.useFakeTimers();
    const win = page();
    showNotice(win.document, 'No article here.', 1000, 'open');
    const host = win.document.documentElement.lastElementChild!;
    expect(host.shadowRoot?.textContent).toContain('No article here.');
    vi.advanceTimersByTime(1001);
    expect(host.isConnected).toBe(false);
  });
});
