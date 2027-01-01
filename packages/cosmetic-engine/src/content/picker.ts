/**
 * Banish (`picker` in the code), page side (isolated world, top frame), on the same page
 * tool as the zapper (page-tool.ts): a small bar in the browser's top layer,
 * a glass that takes the pointer, and a closed shadow root the page cannot
 * read or restyle. Hover shows the element and its selector; a click (or
 * Enter) opens a sheet over the bar: a slider from the exact selector to
 * broader ones, the filter (editable), where to hide (this site, the domain,
 * all sites), Hide or Remove, Preview, "Block its request" and Save. Saving
 * goes to the background with the session token; the background checks the
 * token, the tab and the site again.
 */
import { parseProcedural, containsProcedural } from '../procedural.ts';
import { isSafeSelector } from '../css.ts';
import { networkFilterFor } from '../picker-net.ts';
import { select } from './evaluate.ts';
import {
  captureEvents,
  createPageTool,
  DepthWalker,
  describeElement,
  el,
  closeButton,
  icon,
} from './page-tool.ts';
import type { ToolLook } from './tool-look.ts';

export interface PickerCandidate {
  selector: string;
  count: number;
}

export interface TestedMessage {
  type: 'tested';
  selector: string;
  /** -1: the selector is invalid. */
  count: number;
  /** Matches the root element or the body: never saved. */
  root: boolean;
  /** Matches the page's main content: saved only after the user confirms. */
  main: boolean;
}

/** Ancestors considered for candidates. */
const MAX_DEPTH = 8;
const MAX_CLASSES = 3;
const MAX_CANDIDATES = 12;

/** Generated names (hashes, CSS-in-JS) change between page loads: not used in selectors. */
export function looksRandom(name: string): boolean {
  if (name.length > 40) return true;
  if (/^(css|sc|jsx|emotion|styled)-[a-z0-9]+$/i.test(name)) return true;
  const digits = (name.match(/\d/g) ?? []).length;
  if (digits >= 4 && digits / name.length > 0.3) return true;
  // Mixed case and digits with no separator, like "aB3xY9kq".
  if (/^[A-Za-z0-9]{6,}$/.test(name) && /\d/.test(name) && /[a-z]/.test(name) && /[A-Z]/.test(name)) {
    return true;
  }
  return false;
}

const esc = (s: string) => CSS.escape(s);

function part(el: Element): string[] {
  const tag = el.localName;
  const out: string[] = [];
  if (el.id !== '' && !looksRandom(el.id)) out.push(`#${esc(el.id)}`);
  const classes = [...el.classList].filter((c) => !looksRandom(c)).slice(0, MAX_CLASSES);
  if (classes.length > 0) out.push(`${tag}${classes.map((c) => `.${esc(c)}`).join('')}`);
  const src = el.getAttribute('src');
  if (src !== null && src !== '' && src.length < 200 && /^(img|iframe|video|embed|source)$/.test(tag)) {
    out.push(`${tag}[src="${src.replace(/["\\]/g, '\\$&')}"]`);
  }
  return out;
}

/**
 * The place of `el` in the page: steps down from the nearest ancestor with a
 * selector of its own (else from `body`). Finds `el` alone, at any depth.
 */
function placeOf(doc: Document, el: Element): string {
  const steps: string[] = [];
  let from = 'body';
  for (let e: Element | null = el; e && e !== doc.body && e !== doc.documentElement; e = e.parentElement) {
    if (e !== el) {
      const own = part(e).find((p) => countMatches(doc, p) === 1);
      if (own !== undefined) {
        from = own;
        break;
      }
    }
    const tag = esc(e.localName);
    const same = e.parentElement
      ? [...e.parentElement.children].filter((c) => c.localName === e.localName)
      : [e];
    steps.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(e) + 1})` : tag);
  }
  return `${from} > ${steps.join(' > ')}`;
}

/** Does `selector` find an element by its place only? Such a place can later hold another element. */
export function byPlace(selector: string): boolean {
  return /:nth-of-type\(\d+\)/.test(selector);
}

/** Selectors made of the element's own names, and of its parent's with them. */
function ownSelectors(doc: Document, el: Element): string[] {
  const own = part(el);
  const parent = el.parentElement;
  // Child of a named parent: often unique where the child alone is not.
  const named = parent && parent !== doc.body && own[0] !== undefined ? part(parent)[0] : undefined;
  return named === undefined ? own : [...own, `${named} > ${own[0]}`];
}

/** The best selector that finds `el` and nothing else (names before its place), or null. */
export function exactSelector(doc: Document, el: Element): string | null {
  const only = (s: string) => {
    const m = match(doc, s);
    return m?.length === 1 && m[0] === el;
  };
  const named = ownSelectors(doc, el).find(only);
  if (named !== undefined) return named;
  const place = placeOf(doc, el);
  return only(place) ? place : null;
}

/** Counts matches, or -1 for an invalid or unsafe selector. */
export function countMatches(doc: Document, selector: string): number {
  return match(doc, selector)?.length ?? -1;
}

function match(doc: Document, selector: string): Element[] | null {
  try {
    if (containsProcedural(selector)) {
      const p = parseProcedural(selector);
      return p.ok ? select(doc, p.filter, null) : null;
    }
    if (!isSafeSelector(selector)) return null;
    return [...doc.querySelectorAll(selector)];
  } catch {
    return null;
  }
}

/**
 * Selector candidates for `el`, each with its match count: first the one that
 * finds `el` alone, then broader ones of its own, then those of its ancestors.
 */
export function candidatesFor(doc: Document, el: Element): PickerCandidate[] {
  const seen = new Set<string>();
  const out: PickerCandidate[] = [];
  const add = (selector: string) => {
    if (seen.has(selector) || out.length >= MAX_CANDIDATES) return;
    seen.add(selector);
    const count = countMatches(doc, selector);
    if (count > 0) out.push({ selector, count });
  };
  const exact = exactSelector(doc, el);
  if (exact !== null) add(exact);
  let depth = 0;
  for (let e: Element | null = el; e && e !== doc.body && e !== doc.documentElement; e = e.parentElement) {
    for (const s of ownSelectors(doc, e)) add(s);
    if (++depth >= MAX_DEPTH) break;
  }
  return out;
}

/** How many elements share `el`'s own first name (1 when it has none). */
function alike(doc: Document, el: Element): number {
  const own = part(el)[0];
  return own === undefined ? 1 : Math.max(1, countMatches(doc, own));
}

/** Blocking-filter suggestions from the URLs the element and its children load. */
export function networkFor(el: Element): string[] {
  const urls = new Set<string>();
  const nodes = [el, ...el.querySelectorAll('[src]')].slice(0, 50);
  for (const n of nodes) {
    const src = (n as HTMLImageElement).src;
    if (typeof src === 'string' && src !== '') {
      const f = networkFilterFor(src);
      if (f !== null) urls.add(f);
    }
  }
  return [...urls].slice(0, 5);
}

/** The element that holds the page's main content, or null. */
export function mainContent(doc: Document): Element | null {
  const named = doc.querySelector('main, [role="main"], article');
  if (named) return named;
  let best: Element | null = null;
  let most = 0;
  for (const el of doc.querySelectorAll('div, section')) {
    let own = 0;
    for (const p of el.children) if (p.localName === 'p') own += p.textContent?.length ?? 0;
    if (own > most) [best, most] = [el, own];
  }
  return most >= 500 ? best : null;
}

export function testSelector(doc: Document, selector: string): TestedMessage {
  const found = match(doc, selector);
  if (found === null) return { type: 'tested', selector, count: -1, root: false, main: false };
  const main = mainContent(doc);
  return {
    type: 'tested',
    selector,
    count: found.length,
    root: found.some((e) => e === doc.documentElement || e === doc.body || e === doc.head),
    main: main !== null && found.some((e) => e === main || e.contains(main)),
  };
}

const PICKER_CSS = `
.nw { position: fixed; right: 14px; bottom: 14px; }
.nw.left { right: auto; left: 14px; }
.nw.wide { width: 372px; }
.pn { display: flex; flex-direction: column; gap: 10px; padding: 9px 11px; }
.wide > .pn { padding: 11px 12px; }
.bar, .row { display: flex; align-items: center; gap: 9px; }
.bar { flex-wrap: wrap; }
.tt { min-width: 96px; }
.tt .mu { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ky { display: inline-flex; align-items: center; gap: 4px; }
.sheet, .saved { display: flex; flex-direction: column; gap: 10px; }
.slider input { flex: 1; min-width: 0; height: 16px; margin: 0; appearance: none; background: transparent; cursor: pointer; }
.slider input:disabled { opacity: .45; cursor: default; }
.slider input::-webkit-slider-runnable-track { height: 3px; background: var(--ln); }
.slider input::-moz-range-track { height: 3px; background: var(--ln); }
.slider input::-webkit-slider-thumb { appearance: none; width: 9px; height: 15px; margin-top: -6px; border: 0; border-radius: 0;
  background: var(--fill); box-shadow: 0 0 6px color-mix(in srgb, var(--fill) calc(70% * var(--gl)), transparent); }
.slider input::-moz-range-thumb { width: 9px; height: 15px; border: 0; border-radius: 0; background: var(--fill); }
.filter, code { width: 100%; font: 11.5px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--tx);
  background: var(--bg); border: 1px solid var(--ln); border-radius: 0; padding: 6px 9px; margin: 0; resize: none; word-break: break-all; }
.filter:not([readonly]) { border-color: var(--ink); }
.lb { width: 46px; }
.ft { border-top: 1px solid var(--ln); padding-top: 10px; gap: 5px; flex-wrap: wrap; }
.ft .p { margin-left: auto; }
label.confirm { display: flex; gap: 6px; align-items: flex-start; }
label.confirm input { accent-color: var(--fill); }
`;

/** Where a picked filter applies. */
export type PickScope = 'site' | 'domain' | 'all';

export interface PickerHooks {
  /** Saves the filter (`generic`: the user chose all sites). Rejects with the reason. */
  save(filter: string, generic: boolean): Promise<string>;
  undo(filter: string): Promise<void>;
}

/** The selector part of a cosmetic filter (`host##selector`), or null for a network filter. */
export function cosmeticBody(filter: string): string | null {
  const i = filter.indexOf('##');
  return i === -1 ? null : filter.slice(i + 2).trim();
}

/**
 * Starts a picker session. `host` is the page's site and `domain` its
 * registrable domain (from the background). Returns a function that ends it.
 */
export function startPicker(
  doc: Document,
  site: { host: string; domain: string },
  hooks: PickerHooks,
  look: ToolLook,
): () => void {
  const win = doc.defaultView!;
  const E = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: Parameters<typeof el>[2] = {},
    children: (Node | string)[] = [],
  ) => el(doc, tag, props, children);
  const button = (text: string, k: string, title?: string, className?: string) =>
    E('button', {
      text,
      attrs: { type: 'button', 'data-k': k },
      ...(title ? { title } : {}),
      ...(className ? { className } : {}),
    });

  // Sheet (after a pick)
  const range = E('input', {
    attrs: {
      type: 'range',
      min: '0',
      max: '0',
      value: '0',
      'data-k': 'range',
      'aria-label': 'Exact or broad',
    },
  });
  const filterBox = E('textarea', {
    className: 'filter',
    attrs: { rows: '2', spellcheck: 'false', readonly: '', 'data-k': 'filter', 'aria-label': 'Filter' },
  });
  const count = E('div', { className: 'mu', attrs: { role: 'status', 'data-k': 'count' } });
  const confirmBox = E('input', { attrs: { type: 'checkbox', 'data-k': 'confirm-main' } });
  const confirm = E('label', { className: 'confirm warn' }, [
    confirmBox,
    "This hides the page's main content. Save it anyway.",
  ]);
  const scopeBtns = {
    site: button('This site', 'scope-site', site.host),
    domain: button('Domain', 'scope-domain', `All of ${site.domain}`),
    all: button('All sites', 'scope-all', 'Every site'),
  } as const;
  const modeBtns = {
    hide: button('Hide', 'mode-hide', 'Hide matching elements'),
    remove: button('Remove', 'mode-remove', 'Take matching elements out of the page (:remove())'),
  } as const;
  const previewBtn = button('Preview', 'preview', 'Hide the matches on this page now');
  const editBtn = button('Edit', 'edit', 'Change the filter by hand', 'tx');
  const netBtn = button(
    'Block its request',
    'network',
    'Block what the element loads instead of hiding it',
    'tx',
  );
  const repickBtn = button('Pick again', 'repick', 'Choose another element', 'tx');
  const saveBtn = E(
    'button',
    { className: 'p', title: 'Save to My filters (Enter)', attrs: { type: 'button', 'data-k': 'save' } },
    ['Save', E('kbd', { text: 'Enter' })],
  );
  const error = E('div', { className: 'bad', attrs: { role: 'alert', 'data-k': 'error' } });
  const allNote = E('div', {
    className: 'warn',
    text: 'All sites: this hides matching elements on every site.',
  });
  const space = () => E('i', { className: 'f' });
  const label = (text: string) => E('span', { className: 'mu lb', text });
  const sheet = E('div', { className: 'sheet', attrs: { 'data-k': 'sheet' } }, [
    E('div', { className: 'row slider mu' }, ['Exact', range, 'Broad']),
    filterBox,
    count,
    confirm,
    E('div', { className: 'row' }, [
      label('Where'),
      E(
        'span',
        { className: 'sg', attrs: { role: 'group', 'aria-label': 'Where to hide' } },
        Object.values(scopeBtns),
      ),
    ]),
    allNote,
    E('div', { className: 'row' }, [
      label('How'),
      E(
        'span',
        { className: 'sg', attrs: { role: 'group', 'aria-label': 'Hide or remove' } },
        Object.values(modeBtns),
      ),
      space(),
      previewBtn,
    ]),
    error,
    E('div', { className: 'row ft' }, [editBtn, netBtn, repickBtn, space(), saveBtn]),
  ]);
  // After saving
  const savedCode = E('code', { attrs: { 'data-k': 'saved-filter' } });
  const undoBtn = button('Undo', 'undo', undefined, 'tx');
  const anotherBtn = button('Banish another', 'another');
  const doneBtn = button('Done', 'done', undefined, 'p');
  const savedError = E('div', { className: 'bad', attrs: { role: 'alert' } });
  const saved = E('div', { className: 'saved', attrs: { 'data-k': 'saved' } }, [
    savedCode,
    E('div', { className: 'mu', text: 'Remove it any time: Dashboard → Rules (My filters).' }),
    savedError,
    E('div', { className: 'row ft' }, [undoBtn, space(), anotherBtn, doneBtn]),
  ]);
  // Bar
  const hint = E('span', { className: 'mu', attrs: { role: 'status', 'data-k': 'hint' } });
  const keys = E(
    'span',
    { className: 'mu ky', title: 'Arrow keys: a bigger or smaller element. Enter picks it.' },
    [E('kbd', { text: '↑' }), E('kbd', { text: '↓' }), 'size'],
  );
  const { button: closeBtn, keys: showKeys } = closeButton(doc, 'Banish');
  const bar = E('div', { className: 'bar', attrs: { role: 'toolbar', 'aria-label': 'NoAd Banish' } }, [
    icon(doc, ['M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM9 9l6 6M15 9l-6 6']),
    E('div', { className: 'tt' }, [E('b', { text: 'Banish' }), hint]),
    keys,
    space(),
    closeBtn,
  ]);
  const panel = E('div', { className: 'nw', attrs: { 'data-k': 'panel' } }, [
    E('div', { className: 'pn' }, [bar, sheet, saved]),
  ]);
  const tool = createPageTool(doc, 'noad-picker', PICKER_CSS, [panel], look);

  type Phase = 'picking' | 'picked' | 'saved';
  let phase: Phase = 'picking';
  const walker = new DepthWalker(doc);
  let pointer = { x: 0, y: 0 };
  let picked: Element | null = null;
  let candidates: PickerCandidate[] = [];
  let network: string[] = [];
  let index = 0;
  let scope: PickScope = 'site';
  let mode: 'hide' | 'remove' = 'hide';
  /** A network filter chosen with "Block its request" (cycles through the suggestions). */
  let netIndex = -1;
  let editing = false;
  let preview = false;
  let confirmedFor: string | null = null;
  let savedFilter: string | null = null;
  let busy = false;

  const scopeHost = () => (scope === 'all' ? '' : scope === 'domain' ? site.domain : site.host);
  /** "Remove" with a selector by place would take out the next element too, again and again. */
  const canRemove = () => !byPlace(candidates[index]?.selector ?? '');
  const built = () => {
    if (netIndex >= 0) return network[netIndex] ?? '';
    const c = candidates[index];
    return c ? `${scopeHost()}##${c.selector}${mode === 'remove' && canRemove() ? ':remove()' : ''}` : '';
  };
  const current = () => (editing ? filterBox.value.trim() : built());

  // Preview: matches hidden now (a stylesheet, or inline for procedural selectors).
  let previewStyle: HTMLStyleElement | null = null;
  let inline: HTMLElement[] = [];
  const hideInline = (selector: string): HTMLElement[] => {
    const els = (match(doc, selector) ?? []).filter((e): e is HTMLElement => e instanceof HTMLElement);
    for (const e of els) e.style.setProperty('display', 'none', 'important');
    return els;
  };
  const setPreview = (selector: string | null) => {
    previewStyle?.remove();
    previewStyle = null;
    for (const e of inline) e.style.removeProperty('display');
    inline = [];
    if (selector === null) return;
    if (containsProcedural(selector)) inline = hideInline(selector);
    else if (isSafeSelector(selector)) {
      previewStyle = doc.createElement('style');
      previewStyle.textContent = `${selector}{display:none!important}`;
      (doc.head ?? doc.documentElement).append(previewStyle);
    }
  };

  const render = () => {
    sheet.hidden = phase !== 'picked';
    saved.hidden = phase !== 'saved';
    keys.hidden = phase !== 'picking';
    panel.classList.toggle('wide', phase !== 'picking');
    hint.className = phase === 'saved' ? 'ok' : 'mu';
    hint.textContent = phase === 'saved' ? 'Saved to My filters' : 'Click an element';
    if (phase === 'saved') {
      savedCode.textContent = savedFilter ?? '';
      undoBtn.disabled = busy;
      return;
    }
    if (phase !== 'picked') {
      const cur = walker.current;
      if (cur && cur.isConnected) {
        tool.highlight([cur], `${describeElement(cur)} · ${alike(doc, cur)} on page`, 'hover');
      } else tool.highlight([], null, 'hover');
      return;
    }
    const filter = current();
    if (!editing) filterBox.value = filter;
    filterBox.readOnly = !editing;
    editBtn.textContent = editing ? 'Done' : 'Edit';
    range.max = String(Math.max(0, candidates.length - 1));
    range.value = String(index);
    range.disabled = editing || netIndex >= 0 || candidates.length < 2;
    const body = cosmeticBody(filter);
    for (const [k, b] of Object.entries(scopeBtns)) b.setAttribute('aria-pressed', String(scope === k));
    for (const [k, b] of Object.entries(modeBtns))
      b.setAttribute('aria-pressed', String((canRemove() ? mode : 'hide') === k));
    for (const b of [...Object.values(scopeBtns), ...Object.values(modeBtns)])
      b.disabled = editing || netIndex >= 0;
    modeBtns.remove.disabled ||= !canRemove();
    modeBtns.remove.title = canRemove()
      ? 'Take matching elements out of the page (:remove())'
      : 'This element has no name of its own, so NoAd can only hide it. A broader filter can remove.';
    allNote.hidden = body === null || scope !== 'all';
    netBtn.hidden = network.length === 0;
    netBtn.textContent = netIndex >= 0 ? 'Hide it instead' : 'Block its request';
    previewBtn.disabled = body === null || body === '';
    previewBtn.setAttribute('aria-pressed', String(preview));
    previewBtn.textContent = preview ? 'Stop preview' : 'Preview';
    let blocked = filter === '';
    let matches: Element[] = [];
    if (body === null) {
      hint.textContent = 'Blocks a request';
      count.hidden = false;
      count.className = 'mu';
      count.textContent = 'Network filter: blocks the request on later loads.';
      confirm.hidden = true;
    } else {
      const t = testSelector(doc, body);
      matches = match(doc, body) ?? [];
      hint.textContent =
        t.count > 0 ? `${t.count} element${t.count === 1 ? '' : 's'} selected` : 'Nothing selected';
      // The line under the filter: only when something is wrong with it.
      count.hidden = t.count > 0 && !t.root;
      count.className = t.count === 0 ? 'warn' : 'bad';
      count.textContent =
        t.count < 0
          ? 'Invalid selector.'
          : t.count === 0
            ? 'Matches nothing on this page.'
            : 'This hides the whole page. Pick a smaller element.';
      confirm.hidden = !(t.main && !t.root);
      confirmBox.checked = confirmedFor === body;
      blocked ||= t.count <= 0 || t.root || (t.main && confirmedFor !== body);
    }
    saveBtn.disabled = busy || blocked;
    setPreview(preview && body ? body : null);
    tool.highlight(
      preview ? [] : matches,
      matches.length > 0 ? `${matches.length} match${matches.length === 1 ? '' : 'es'}` : null,
      'sel',
    );
    // Keep the panel off the picked element when it sits bottom right.
    const r = picked?.getBoundingClientRect();
    panel.classList.toggle(
      'left',
      r !== undefined && r.right > win.innerWidth - 390 && r.bottom > win.innerHeight - 260 && r.left > 400,
    );
  };

  const choose = (e: Element) => {
    picked = e;
    candidates = candidatesFor(doc, e);
    network = networkFor(e);
    index = 0;
    netIndex = -1;
    editing = false;
    preview = false;
    error.textContent = '';
    phase = 'picked';
    render();
  };
  const repick = () => {
    setPreview(null);
    phase = 'picking';
    picked = null;
    walker.at(null);
    error.textContent = '';
    render();
  };
  const save = async () => {
    if (saveBtn.disabled) return;
    const filter = current();
    const body = cosmeticBody(filter);
    busy = true;
    error.textContent = '';
    render();
    try {
      savedFilter = await hooks.save(filter, body !== null && filter.startsWith('##'));
      preview = false;
      setPreview(null);
      // The background inserts the stylesheet; a procedural rule hides here until the next load.
      if (body !== null && containsProcedural(body)) hideInline(body);
      phase = 'saved';
      savedError.textContent = '';
    } catch (e) {
      error.textContent = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
      render();
    }
  };
  const undo = async () => {
    if (savedFilter === null) return;
    busy = true;
    render();
    try {
      await hooks.undo(savedFilter);
      savedFilter = null;
      repick();
    } catch (e) {
      savedError.textContent = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
      render();
    }
  };

  const stopEvents = captureEvents(win, tool, {
    close: () => stop(),
    keys: showKeys,
    move(x, y) {
      pointer = { x, y };
      tool.keepOnTop(x, y);
      if (phase !== 'picking') return;
      const before = walker.current;
      if (walker.at(tool.elementAt(x, y)) !== before) render();
    },
    click(x, y) {
      tool.keepOnTop(x, y);
      if (phase !== 'picking') return;
      const t = walker.current ?? walker.at(tool.elementAt(x, y));
      if (t) choose(t);
    },
    key(e) {
      // Keys typed in the filter field go to it (a window listener sees only the host).
      const typing = editing && tool.shadow.activeElement === filterBox;
      if (e.key === 'Escape') {
        e.preventDefault();
        stop();
      } else if (typing) {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          void save();
        }
      } else if (phase === 'picking' && e.key === 'ArrowUp') {
        e.preventDefault();
        if (!walker.current) walker.at(tool.elementAt(pointer.x, pointer.y));
        walker.bigger();
        render();
      } else if (phase === 'picking' && e.key === 'ArrowDown') {
        e.preventDefault();
        walker.smaller();
        render();
      } else if (phase === 'picking' && e.key === 'Enter' && walker.current) {
        e.preventDefault();
        choose(walker.current);
      } else if (phase === 'picked' && e.key === 'Enter') {
        e.preventDefault();
        void save();
      } else if (phase === 'picked' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !range.disabled) {
        e.preventDefault();
        index = Math.min(candidates.length - 1, Math.max(0, index + (e.key === 'ArrowRight' ? 1 : -1)));
        render();
      }
    },
  });
  const redraw = () => render();
  win.addEventListener('scroll', redraw, { capture: true, passive: true });
  win.addEventListener('resize', redraw, { passive: true });

  // Clicks and typing go through the tool (the page never sees them); a
  // checkbox's change event stays in the shadow root.
  const on = (b: HTMLElement, type: 'click' | 'input', f: () => void) => tool.act(b, f, type);
  on(range, 'input', () => {
    index = Number(range.value);
    render();
  });
  on(filterBox, 'input', () => render());
  confirmBox.addEventListener('change', (e) => {
    if (!e.isTrusted) return;
    confirmedFor = confirmBox.checked ? cosmeticBody(current()) : null;
    render();
  });
  for (const [k, b] of Object.entries(scopeBtns)) {
    on(b, 'click', () => {
      scope = k as PickScope;
      render();
    });
  }
  for (const [k, b] of Object.entries(modeBtns)) {
    on(b, 'click', () => {
      mode = k as 'hide' | 'remove';
      render();
    });
  }
  on(previewBtn, 'click', () => {
    preview = !preview;
    render();
  });
  on(editBtn, 'click', () => {
    if (!editing) filterBox.value = current();
    editing = !editing;
    render();
    if (editing) filterBox.focus();
  });
  on(netBtn, 'click', () => {
    netIndex = netIndex >= 0 ? -1 : 0;
    editing = false;
    render();
  });
  on(repickBtn, 'click', repick);
  on(saveBtn, 'click', () => void save());
  on(undoBtn, 'click', () => void undo());
  on(anotherBtn, 'click', repick);
  on(doneBtn, 'click', () => stop());
  on(closeBtn, 'click', () => stop());
  render();

  let stopped = false;
  function stop(): void {
    if (stopped) return;
    stopped = true;
    setPreview(null);
    stopEvents();
    win.removeEventListener('scroll', redraw, { capture: true });
    win.removeEventListener('resize', redraw);
    tool.destroy();
  }
  return stop;
}
