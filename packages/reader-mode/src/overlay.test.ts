import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultReaderPrefs } from '@noad/shared-types';
import { extractArticle } from './extract.ts';
import { openOverlay, sectionMinutes, showNotice, SIZE_PRESETS } from './overlay.ts';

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

  it('lists headings in Contents when there are enough, and closes after a jump', () => {
    const win = page('29-wiki-containers.html');
    const o = open(win as never);
    const root = o.shadow!;
    const toggle = root.querySelector<HTMLButtonElement>('button.contents')!;
    expect(toggle).not.toBeNull();
    toggle.click();
    expect(root.querySelector('.toc')?.hasAttribute('hidden')).toBe(false);
    const items = root.querySelectorAll('.toc li button');
    expect(items.length).toBeGreaterThanOrEqual(3);
    (items[1] as HTMLButtonElement).click();
    expect(root.querySelector('.toc')?.hasAttribute('hidden')).toBe(true);
    o.close();
  });

  it('uses the NoAd accent in all themes but High contrast', () => {
    const o = open(page() as never, { accent: { fill: '#3dff9a', dark: '#3dff9a', light: '#0d6e3c' } });
    const frame = o.shadow!.querySelector<HTMLElement>('.reader')!;
    expect(frame.hasAttribute('data-accent')).toBe(true);
    expect(frame.style.getPropertyValue('--ac-light')).toBe('#0d6e3c');
    expect(frame.style.getPropertyValue('--ac-fill')).toBe('#3dff9a');
    o.close();
    const plain = open(page() as never);
    expect(plain.shadow!.querySelector('.reader')!.hasAttribute('data-accent')).toBe(false);
    plain.close();
  });

  it('sets the text size from a preset or the stepper, and shows a sample line', () => {
    const o = open(page() as never);
    const root = o.shadow!;
    const presets = [...root.querySelectorAll<HTMLButtonElement>('.preset')];
    expect(presets.map((b) => Number(b.dataset['size']))).toEqual([...SIZE_PRESETS]);
    presets[3]!.click();
    expect(o.prefs().fontSize).toBe(SIZE_PRESETS[3]);
    expect(presets[3]!.getAttribute('aria-pressed')).toBe('true');
    root.querySelector<HTMLButtonElement>('button[aria-label="Text size: larger"]')!.click();
    expect(o.prefs().fontSize).toBe(SIZE_PRESETS[3] + 1);
    expect(presets.every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true);
    expect(root.querySelector('.sample')).not.toBeNull();
    expect(root.querySelector('button.fontFamily-mono .aa')?.textContent).toBe('Aa');
    o.close();
  });

  it('opens Contents with T, Settings with S and steps focus mode with F', () => {
    const o = open(page('29-wiki-containers.html') as never);
    const root = o.shadow!;
    const scroller = root.querySelector('.scroller')!;
    key(scroller, 't');
    expect(root.querySelector('.toc')?.hasAttribute('hidden')).toBe(false);
    key(scroller, 's');
    expect(root.querySelector('.panel')?.hasAttribute('hidden')).toBe(false);
    key(scroller, 'f');
    expect(o.prefs().focus).toBe('dim');
    root.querySelector<HTMLButtonElement>('button.focus-toggle')!.click();
    expect(o.prefs().focus).toBe('ruler');
    expect(root.querySelector('button.focus-toggle')?.getAttribute('aria-pressed')).toBe('true');
    o.close();
  });

  it('keeps Contents open beside the text in a wide window', () => {
    const win = page('29-wiki-containers.html');
    Object.defineProperty(win, 'innerWidth', { value: 1400 });
    const o = open(win as never);
    const root = o.shadow!;
    expect(root.querySelector<HTMLElement>('.reader')!.dataset['toc']).toBe('side');
    expect(root.querySelector('.toc')?.hasAttribute('hidden')).toBe(false);
    root.querySelectorAll<HTMLButtonElement>('.toc li button')[1]!.click();
    expect(root.querySelector('.toc')?.hasAttribute('hidden')).toBe(false);
    expect(root.querySelectorAll('.toc .min').length).toBeGreaterThanOrEqual(2);
    o.close();
  });

  it('splits the reading time between sections by their words', () => {
    const doc = new JSDOM(
      `<div><h2>A</h2><p>${'w '.repeat(200)}</p><h2>B</h2><p>${'w '.repeat(1000)}</p></div>`,
    ).window.document;
    const root = doc.querySelector('div')!;
    expect(sectionMinutes(doc, root, [...root.querySelectorAll('h2')], 1202, 6)).toEqual([1, 5]);
  });

  it('has no Contents button for a short article without headings', () => {
    const o = open(page() as never);
    expect(o.shadow!.querySelector('button.contents')).toBeNull();
    o.close();
  });

  it('shows the reading time, and focus mode with the ruler', () => {
    const win = page();
    const o = open(win as never);
    const root = o.shadow!;
    expect(root.querySelector('.left')?.textContent).toMatch(/^\d+ min read$/);
    root.querySelector<HTMLButtonElement>('button.focus-ruler')!.click();
    expect(root.querySelector<HTMLElement>('.reader')!.dataset['focus']).toBe('ruler');
    expect(root.querySelector('.ruler')?.hasAttribute('hidden')).toBe(false);
    expect(o.prefs().focus).toBe('ruler');
    root.querySelector<HTMLButtonElement>('button.focus-off')!.click();
    expect(root.querySelector('.ruler')?.hasAttribute('hidden')).toBe(true);
    o.close();
  });

  it('asks for the fonts the preferences need, and again when they change', () => {
    const onFonts = vi.fn();
    const o = open(page() as never, { onFonts });
    expect(onFonts).toHaveBeenLastCalledWith(['serif']);
    o.shadow!.querySelector<HTMLButtonElement>('button.theme-cyberpunk')!.click();
    expect(onFonts).toHaveBeenLastCalledWith(['serif', 'display']);
    o.shadow!.querySelector<HTMLButtonElement>('button.fontFamily-system')!.click();
    expect(onFonts).toHaveBeenLastCalledWith(['display']);
    o.close();
  });

  describe('read aloud', () => {
    function fakeSpeech(win: object, voices: Partial<SpeechSynthesisVoice>[]) {
      const spoken: { text: string; voice: string | undefined; rate: number }[] = [];
      let last: { onend: (() => void) | null } | null = null;
      class Utterance {
        text: string;
        voice: SpeechSynthesisVoice | null = null;
        lang = '';
        rate = 1;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      }
      const synth = {
        speak: vi.fn((u: Utterance) => {
          spoken.push({ text: u.text, voice: u.voice?.name, rate: u.rate });
          last = u;
        }),
        cancel: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        getVoices: () => voices as SpeechSynthesisVoice[],
      };
      Object.defineProperty(win, 'speechSynthesis', { value: synth, configurable: true });
      Object.defineProperty(win, 'SpeechSynthesisUtterance', { value: Utterance, configurable: true });
      return { synth, spoken, finish: () => last?.onend?.() };
    }

    it('uses only voices on this computer, block by block', () => {
      const win = page();
      const s = fakeSpeech(win, [
        { name: 'Online', lang: 'en-US', localService: false, default: true },
        { name: 'Local', lang: 'en-GB', localService: true, default: false },
      ]);
      const onPrefs = vi.fn();
      const o = open(win as never, { onPrefs });
      const root = o.shadow!;
      const speak = root.querySelector<HTMLButtonElement>('button.speak')!;
      expect(speak.disabled).toBe(false);
      speak.click();
      expect(root.querySelector('.speech')?.hasAttribute('hidden')).toBe(false);
      expect(s.spoken[0]).toEqual({ text: 'The Quiet Rise of Rooftop Beekeeping', voice: 'Local', rate: 1 });
      expect(root.querySelector('h1.title')?.hasAttribute('data-speaking')).toBe(true);
      s.finish();
      expect(s.spoken).toHaveLength(2);
      expect(root.querySelector('.content [data-speaking]')?.textContent).toBe(s.spoken[1]!.text);
      root.querySelector<HTMLButtonElement>('.speech button[aria-label="Reading speed: faster"]')!.click();
      expect(s.spoken.at(-1)?.rate).toBe(1.25);
      expect(onPrefs).toHaveBeenLastCalledWith(expect.objectContaining({ speechRate: 1.25 }), false);
      root.querySelector<HTMLButtonElement>('button.play')!.click();
      expect(s.synth.pause).toHaveBeenCalled();
      root.querySelector<HTMLButtonElement>('button.stop')!.click();
      expect(root.querySelector('[data-speaking]')).toBeNull();
      expect(root.querySelector('.speech')?.hasAttribute('hidden')).toBe(true);
      o.close();
    });

    it('is off when the computer has no local voice', () => {
      const win = page();
      fakeSpeech(win, [{ name: 'Online', lang: 'en-US', localService: false, default: true }]);
      const o = open(win as never);
      const speak = o.shadow!.querySelector<HTMLButtonElement>('button.speak')!;
      expect(speak.disabled).toBe(true);
      expect(speak.title).toMatch(/installed on this computer/);
      o.close();
    });

    it('stops speaking when Reader view closes', () => {
      const win = page();
      const s = fakeSpeech(win, [{ name: 'Local', lang: 'en', localService: true, default: true }]);
      const o = open(win as never);
      o.shadow!.querySelector<HTMLButtonElement>('button.speak')!.click();
      s.synth.cancel.mockClear();
      o.close();
      expect(s.synth.cancel).toHaveBeenCalled();
    });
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
