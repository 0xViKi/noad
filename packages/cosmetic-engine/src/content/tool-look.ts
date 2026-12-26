/**
 * The look of NoAd's on-page tools (Zapper, Picker, pop-up notice): the
 * dashboard's theme, accent and panel shape. The values come from the
 * background; each one is checked all the same, because they end up in styles.
 *
 * A tool is a wrapper (`.nw`, which carries the colours and the shape) around
 * a panel (`.pn`). The Notch shape clips its corners, and a clip cuts a box
 * shadow, so there the glow is a filter on the wrapper.
 */
import type { ToolLook } from '@noad/shared-types';

export type { ToolLook };

const THEMES = ['dark', 'light', 'contrast', 'system'] as const;
const SHAPES = ['neon', 'notch', 'frame', 'rail'] as const;
const MOTIONS = ['full', 'reduced', 'off'] as const;

/** The look from a message; the defaults (dark, lime, Neon) for anything unknown. */
export function safeLook(value: unknown): ToolLook {
  const m = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const colour = (v: unknown, or: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : or);
  return {
    theme: THEMES.find((t) => t === m['theme']) ?? 'dark',
    fill: colour(m['fill'], '#3dff9a'),
    onFill: colour(m['onFill'], '#07080d'),
    inkDark: colour(m['inkDark'], '#3dff9a'),
    inkLight: colour(m['inkLight'], '#0d6e3c'),
    shape: SHAPES.find((s) => s === m['shape']) ?? 'neon',
    motion: MOTIONS.find((s) => s === m['motion']) ?? 'full',
  };
}

/** The dashboard's colours (ui-components/tokens.ts), as the tools' variables. `gl` is the glow strength. */
export const TOOL_THEMES = {
  dark: {
    bg: '#0a0d14',
    sf: '#121722',
    sf2: '#182030',
    ln: '#273044',
    tx: '#e8ecf4',
    mu: '#9aa3b8',
    ok: '#3dff9a',
    warn: '#ffb020',
    bad: '#ff4d64',
    gl: '1',
  },
  light: {
    bg: '#f2f3ef',
    sf: '#ffffff',
    sf2: '#e8eae4',
    ln: '#c9cdc3',
    tx: '#0b0d12',
    mu: '#4f5666',
    ok: '#0d6e3c',
    warn: '#8a5200',
    bad: '#b5112c',
    gl: '.5',
  },
  contrast: {
    bg: '#000000',
    sf: '#000000',
    sf2: '#101010',
    ln: '#ffffff',
    tx: '#ffffff',
    mu: '#e6e6e6',
    ok: '#00ff66',
    warn: '#ffcc00',
    bad: '#ff8080',
    gl: '0',
  },
} as const;

/** True when tools may move: full motion, and the system does not ask for less. */
export function mayMove(look: ToolLook, win: Window): boolean {
  return look.motion === 'full' && !(win.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
}

/** Puts the look on a tool's wrapper. */
export function applyLook(wrap: HTMLElement, look: ToolLook, win: Window): void {
  const dark = win.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
  const theme = look.theme === 'system' ? (dark ? 'dark' : 'light') : look.theme;
  for (const [k, v] of Object.entries(TOOL_THEMES[theme])) wrap.style.setProperty(`--${k}`, v);
  const contrast = theme === 'contrast';
  wrap.style.setProperty('--fill', contrast ? '#ffff00' : look.fill);
  wrap.style.setProperty('--on', contrast ? '#000000' : look.onFill);
  wrap.style.setProperty('--ink', contrast ? '#ffff00' : theme === 'light' ? look.inkLight : look.inkDark);
  wrap.style.colorScheme = theme === 'light' ? 'light' : 'dark';
  wrap.dataset['shape'] = look.shape;
}

const corner = (at: string) =>
  `linear-gradient(var(--ink), var(--ink)) ${at} / 14px 2px no-repeat, linear-gradient(var(--ink), var(--ink)) ${at} / 2px 14px no-repeat`;
const cut = (n: number) =>
  `clip-path: polygon(0 0, calc(100% - ${n}px) 0, 100% ${n}px, 100% 100%, ${n}px 100%, 0 calc(100% - ${n}px));`;

/** Styles every tool shares: the panel, its shapes, buttons, choices and key names. */
export const LOOK_CSS = `
.nw, .nw * { box-sizing: border-box; }
.nw { color: var(--tx); font: 12.5px/1.35 system-ui, sans-serif; pointer-events: auto; max-width: calc(100vw - 24px); }
.pn { position: relative; background: var(--sf); border: 1px solid var(--ln);
  box-shadow: 0 0 9px color-mix(in srgb, var(--ink) calc(42% * var(--gl)), transparent), 0 10px 26px rgba(0,0,0,.4); }
[hidden] { display: none !important; }
.ic { width: 20px; height: 20px; flex: none; fill: none; stroke: var(--ink); stroke-width: 1.9; stroke-linejoin: round; stroke-linecap: round;
  filter: drop-shadow(0 0 3px color-mix(in srgb, var(--ink) calc(70% * var(--gl)), transparent)); }
.tt { min-width: 0; line-height: 1.25; }
.tt b { display: block; font-size: 13px; font-weight: 700; color: var(--ink);
  text-shadow: 0 0 8px color-mix(in srgb, var(--ink) calc(45% * var(--gl)), transparent); }
.mu { color: var(--mu); font-size: 11.5px; }
.ok { color: var(--ok); font-size: 12px; }
.warn { color: var(--warn); font-size: 11.5px; }
.bad { color: var(--bad); font-size: 11.5px; }
.f { flex: 1; }
button { font: 600 12px/1 system-ui, sans-serif; height: 28px; padding: 0 11px; margin: 0; display: inline-flex; align-items: center;
  justify-content: center; gap: 7px; white-space: nowrap; background: var(--sf2); color: var(--tx); border: 1px solid var(--ln); border-radius: 0; cursor: pointer; }
button:hover:not(:disabled) { border-color: var(--ink); }
button:focus-visible, input:focus-visible, textarea:focus-visible { outline: 2px solid var(--ink); outline-offset: 1px; }
button:disabled { opacity: .45; cursor: default; }
button.p { background: var(--fill); color: var(--on); border-color: var(--fill);
  box-shadow: 0 0 9px color-mix(in srgb, var(--fill) calc(40% * var(--gl)), transparent); }
button.tx { background: none; border-color: transparent; color: var(--mu); padding: 0 5px; }
button.tx:hover:not(:disabled) { color: var(--ink); border-color: transparent; }
button.esc { background: none; color: var(--mu); }
button.esc:hover { color: var(--ink); }
kbd { font: 600 10px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace; border: 1px solid currentColor; padding: 1px 5px; opacity: .85; }
.sg { display: inline-flex; border: 1px solid var(--ln); background: var(--sf2); padding: 2px; height: 28px; }
.sg button { height: 22px; border: 0; background: transparent; color: var(--mu); font-size: 11.5px; padding: 0 10px; clip-path: none !important; }
.sg button:hover:not(:disabled) { color: var(--ink); }
.sg button[aria-pressed='true'] { background: var(--fill); color: var(--on); }
[data-shape='neon'] > .pn { border-color: color-mix(in srgb, var(--ink) 75%, var(--ln)); }
[data-shape='notch'] { filter: drop-shadow(0 0 5px color-mix(in srgb, var(--ink) calc(45% * var(--gl)), transparent)) drop-shadow(0 10px 18px rgba(0,0,0,.4)); }
[data-shape='notch'] > .pn { border-color: transparent; box-shadow: none;
  background: linear-gradient(var(--sf), var(--sf)) padding-box, linear-gradient(135deg, var(--ink), var(--ln) 55%) border-box; ${cut(12)} }
[data-shape='notch'] button:not(.tx) { ${cut(6)} }
[data-shape='frame'] > .pn::before { content: ''; position: absolute; inset: -1px; pointer-events: none;
  background: ${['top left', 'top right', 'bottom left', 'bottom right'].map(corner).join(', ')}; }
[data-shape='rail'] > .pn { border-left: 3px solid var(--ink); }
`;
