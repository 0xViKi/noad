/**
 * Reader view styles. Bundled fonts (fonts.ts) come first in each stack and
 * system fonts follow, so a page where the fonts cannot load still reads well.
 * Body text is at least 7:1 against the background in every theme (WCAG AAA);
 * secondary text at least 6:1.
 */

const SERIF = `"NoAd Literata", Charter, "Bitstream Charter", "Sitka Text", Cambria, Georgia, serif`;
const SANS = `"NoAd Atkinson", "Atkinson Hyperlegible Next", "Atkinson Hyperlegible", "Helvetica Neue", Arial, "Noto Sans", sans-serif`;
const MONO = `"NoAd JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`;
const UI = `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
const DISPLAY = `"NoAd Space Grotesk", "Space Grotesk", ${UI}`;

const LIGHT = `--bg: #fcfcfa; --fg: #24262b; --head: #16171a; --muted: #575a63; --rule: #e3e3de; --link: #1d4fb8; --bar: #2f6fed; --panel: #f3f3ef; --code: #efefea; --quote: #2f6fed; --mark: rgb(47 111 237 / 0.12); --sel: rgb(47 111 237 / 0.22); color-scheme: light;`;
const DARK = `--bg: #16171b; --fg: #d8d9de; --head: #eeeff2; --muted: #a3a5ae; --rule: #2c2e35; --link: #93b6ff; --bar: #93b6ff; --panel: #1f2126; --code: #23252b; --quote: #93b6ff; --mark: rgb(147 182 255 / 0.12); --sel: rgb(147 182 255 / 0.28); color-scheme: dark;`;

export const READER_CSS = `
:host { all: initial; }
.reader {
  --size: 19px; --leading: 1.6; --serif: ${SERIF}; --sans: ${SANS}; --mono: ${MONO}; --ui: ${UI}; --display: ${DISPLAY};
  ${LIGHT}
  position: fixed; inset: 0; display: flex; flex-direction: column;
  background: var(--bg); color: var(--fg);
  font: 15px/1.4 var(--ui);
  -webkit-font-smoothing: antialiased;
}
.reader[data-theme="paper"] { --bg: #f6f2e8; --fg: #2a2722; --head: #1c1a16; --muted: #5f594e; --rule: #e2dccd; --link: #24548f; --bar: #24548f; --panel: #efe9dc; --code: #ece5d6; --quote: #b08d57; --mark: rgb(176 141 87 / 0.14); --sel: rgb(36 84 143 / 0.2); color-scheme: light; }
.reader[data-theme="sepia"] { --bg: #f4ead5; --fg: #3d2f22; --head: #2e2218; --muted: #664f3b; --rule: #e0d1b2; --link: #7f3d0b; --bar: #a0601d; --panel: #ebdfc4; --code: #e9dbbe; --quote: #a0601d; --mark: rgb(160 96 29 / 0.13); --sel: rgb(160 96 29 / 0.22); color-scheme: light; }
.reader[data-theme="dark"] { ${DARK} }
.reader[data-theme="oled"] { --bg: #000000; --fg: #b4b4ba; --head: #cfcfd4; --muted: #8c8c93; --rule: #1c1c20; --link: #7fa8f5; --bar: #7fa8f5; --panel: #0b0b0d; --code: #0f0f12; --quote: #4a4a52; --mark: rgb(127 168 245 / 0.1); --sel: rgb(127 168 245 / 0.25); color-scheme: dark; }
.reader[data-theme="contrast"] { --bg: #000000; --fg: #ffffff; --head: #ffffff; --muted: #ffffff; --rule: #ffffff; --link: #ffee00; --bar: #ffee00; --panel: #000000; --code: #000000; --quote: #ffee00; --mark: rgb(255 238 0 / 0.2); --sel: #ffee00; color-scheme: dark; }
.reader[data-theme="cyberpunk"] { --bg: #0b0b10; --fg: #e4e4ec; --head: #f5e60a; --muted: #a6a6bd; --rule: #262636; --link: #3fe4ff; --bar: #ff2a6d; --panel: #13131c; --code: #13131c; --quote: #ff4f8b; --mark: rgb(63 228 255 / 0.08); --sel: rgb(255 42 109 / 0.35); color-scheme: dark; }
@media (prefers-color-scheme: dark) { .reader[data-theme="auto"] { ${DARK} } }
::selection { background: var(--sel); }
.reader[data-theme="contrast"] ::selection { color: #000; }

/* Chrome */
.progress { position: absolute; top: 0; left: 0; right: 0; height: 3px; background: var(--bar); transform-origin: 0 50%; transform: scaleX(0); z-index: 4; }
.toolbar { display: flex; align-items: center; gap: 6px; padding: 8px 12px; border-bottom: 1px solid var(--rule); background: var(--bg); flex: none; }
.site { flex: 1; min-width: 0; text-align: center; color: var(--muted); font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.left { font-variant-numeric: tabular-nums; }
button, select { font: inherit; color: inherit; background: transparent; border: 1px solid var(--rule); border-radius: 6px; cursor: pointer; padding: 4px 10px; }
select { background: var(--bg); max-width: 100%; }
button:hover:not(:disabled) { background: var(--panel); }
button:disabled { opacity: 0.45; cursor: default; }
button:focus-visible, select:focus-visible, .scroller:focus-visible, input:focus-visible, a:focus-visible { outline: 2px solid var(--bar); outline-offset: 2px; }
button.icon { min-width: 36px; height: 32px; padding: 0 8px; display: inline-flex; align-items: center; justify-content: center; font-size: 18px; line-height: 1; }
button.icon svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
button.aa { font-family: var(--serif); font-size: 16px; }
button[aria-pressed="true"], button[aria-expanded="true"] { border-color: var(--bar); box-shadow: inset 0 0 0 1px var(--bar); }
.panel { position: absolute; top: 49px; right: 12px; z-index: 3; width: min(360px, calc(100vw - 24px)); max-height: calc(100% - 64px); overflow-y: auto; box-sizing: border-box; background: var(--panel); border: 1px solid var(--rule); border-radius: 10px; padding: 12px; box-shadow: 0 8px 24px rgb(0 0 0 / 0.18); display: grid; gap: 10px; }
.panel[hidden], .toc[hidden], .speech[hidden], .ruler[hidden] { display: none; }
.row { display: grid; gap: 6px; font-size: 13px; }
.label { color: var(--muted); }
.choices { display: flex; flex-wrap: wrap; gap: 6px; }
.choice { font-size: 13px; }
.theme-auto { background: linear-gradient(135deg, #fcfcfa 50%, #16171b 50%); color: #24262b; }
.theme-light { background: #fcfcfa; color: #24262b; }
.theme-paper { background: #f6f2e8; color: #2a2722; }
.theme-sepia { background: #f4ead5; color: #3d2f22; }
.theme-dark { background: #16171b; color: #d8d9de; }
.theme-oled { background: #000; color: #b4b4ba; }
.theme-contrast { background: #000; color: #fff; text-decoration: underline; }
.theme-cyberpunk { background: #0b0b10; color: #f5e60a; font-family: var(--display); letter-spacing: 0.04em; }
.fontFamily-serif { font-family: var(--serif); }
.fontFamily-sans { font-family: var(--sans); }
.fontFamily-mono { font-family: var(--mono); }
.stepper { display: flex; align-items: center; gap: 8px; }
.stepper .value { min-width: 48px; text-align: center; font-variant-numeric: tabular-nums; }
.check { display: flex; align-items: center; gap: 6px; }

/* Contents */
.toc { position: absolute; top: 49px; left: 12px; z-index: 3; width: min(320px, calc(100vw - 24px)); max-height: calc(100% - 64px); overflow-y: auto; box-sizing: border-box; background: var(--panel); border: 1px solid var(--rule); border-radius: 10px; padding: 8px; box-shadow: 0 8px 24px rgb(0 0 0 / 0.18); }
.toc ol { list-style: none; margin: 0; padding: 0; }
.toc button { display: block; width: 100%; text-align: start; border: 0; border-radius: 6px; padding: 6px 8px; font-size: 13px; line-height: 1.35; color: var(--fg); }
.toc li[data-level="3"] button { padding-inline-start: 22px; color: var(--muted); }
.toc li[data-level="4"] button { padding-inline-start: 36px; color: var(--muted); }
.toc button[aria-current="true"] { background: var(--mark); color: var(--head); box-shadow: inset 2px 0 0 var(--bar); }

/* Read aloud */
.speech { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 12px; border-bottom: 1px solid var(--rule); background: var(--panel); font-size: 13px; flex: none; }
.speech .rate { min-width: 44px; text-align: center; font-variant-numeric: tabular-nums; }
.speech .voice { flex: 1 1 160px; min-width: 0; }
.speech .note { color: var(--muted); }

/* Article */
.stage { position: relative; flex: 1; min-height: 0; display: flex; }
.scroller { flex: 1; overflow-y: auto; overscroll-behavior: contain; outline: none; }
.ruler { position: absolute; left: 0; right: 0; top: 35%; height: calc(var(--size) * var(--leading) + 6px); transform: translateY(-50%); background: var(--mark); border-block: 1px solid color-mix(in srgb, var(--bar) 35%, transparent); pointer-events: none; z-index: 1; }
main { box-sizing: border-box; margin: 0 auto; padding: 40px 22px 35vh; max-width: 68ch; font-size: var(--size); }
.reader[data-width="narrow"] main { max-width: 56ch; }
.reader[data-width="wide"] main { max-width: 88ch; }
article { font-size: var(--size); line-height: var(--leading); font-family: var(--serif); overflow-wrap: break-word; font-kerning: normal; text-rendering: optimizeLegibility; font-variant-ligatures: common-ligatures; hyphens: auto; }
.reader[data-font="sans"] article { font-family: var(--sans); }
.reader[data-font="system"] article { font-family: var(--ui); }
.reader[data-font="mono"] article { font-family: var(--mono); font-size: calc(var(--size) * 0.92); }
header { margin-bottom: 1.75em; border-bottom: 1px solid var(--rule); padding-bottom: 1.1em; }
.title { font-size: 2em; line-height: 1.15; margin: 0 0 0.45em; color: var(--head); font-weight: 700; letter-spacing: -0.015em; text-wrap: balance; hyphens: manual; }
.meta { color: var(--muted); font-size: 0.78em; margin: 0; font-family: var(--ui); letter-spacing: 0.01em; }
.content h1, .content h2, .content h3, .content h4, .content h5, .content h6 { line-height: 1.25; margin: 1.8em 0 0.6em; color: var(--head); text-wrap: balance; hyphens: manual; scroll-margin-top: 16px; }
.content h1 { font-size: 1.55em; } .content h2 { font-size: 1.35em; } .content h3 { font-size: 1.15em; } .content h4 { font-size: 1em; }
.content p { text-wrap: pretty; }
.content p, .content ul, .content ol, .content blockquote, .content pre, .content table, .content figure, .content dl { margin: 0 0 1.1em; }
.content li { margin-bottom: 0.35em; }
.content li::marker { color: var(--muted); }
.content a { color: var(--link); text-decoration-thickness: 1px; text-underline-offset: 0.18em; text-decoration-color: color-mix(in srgb, var(--link) 55%, transparent); }
.content a:hover { text-decoration-color: currentColor; }
.reader[data-theme="contrast"] .content a, .reader[data-theme="contrast"] footer a { text-decoration-thickness: 2px; text-decoration-color: currentColor; }
.content img { display: block; max-width: 100%; height: auto; margin: 0 auto; border-radius: 6px; }
.reader[data-images="small"] .content img { max-width: 50%; }
.reader[data-images="none"] .content img, .reader[data-images="none"] .content figure { display: none; }
.content figure { margin-inline: 0; }
.content figcaption { color: var(--muted); font-size: 0.78em; margin-top: 0.5em; text-align: center; font-family: var(--ui); }
.content blockquote { border-inline-start: 3px solid var(--quote); padding: 0.1em 0 0.1em 1em; color: var(--fg); font-style: italic; margin-inline: 0; }
.content pre { background: var(--code); padding: 14px 16px; border-radius: 8px; overflow-x: auto; font-size: 0.84em; line-height: 1.5; hyphens: none; }
.content code { font-family: var(--mono); font-size: 0.88em; background: var(--code); padding: 0.1em 0.3em; border-radius: 4px; }
.content pre code { font-size: inherit; background: none; padding: 0; }
.content table { border-collapse: collapse; display: block; overflow-x: auto; font-size: 0.85em; font-family: var(--ui); }
.content th, .content td { border: 1px solid var(--rule); padding: 6px 10px; text-align: start; vertical-align: top; }
.content th { background: var(--panel); }
.content caption { color: var(--muted); font-size: 0.9em; padding: 4px; }
.content hr { border: 0; border-top: 1px solid var(--rule); margin: 2em 0; }
footer { margin-top: 3em; padding-top: 1em; border-top: 1px solid var(--rule); color: var(--muted); font-size: 0.8em; font-family: var(--ui); }
footer a { color: var(--link); }
[data-speaking] { background: var(--mark); box-shadow: -10px 0 0 var(--mark), 10px 0 0 var(--mark); border-radius: 2px; }

/* Focus mode: the block on the reading line stays bright. */
.reader[data-focus]:not([data-focus="off"]) .content :is(p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, figure, dt, dd, table):not([data-current]):not(:has([data-current])):not([data-current] *) { opacity: 0.3; }
.reader[data-theme="contrast"][data-focus]:not([data-focus="off"]) .content :is(p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, figure, dt, dd, table):not([data-current]):not(:has([data-current])):not([data-current] *) { opacity: 0.5; }

/* Paper: a faint fibre texture (gradients only, so the page's CSP cannot block it). */
.reader[data-theme="paper"] .scroller { background-image: radial-gradient(rgb(120 96 60 / 0.06) 1px, transparent 1.2px), radial-gradient(rgb(120 96 60 / 0.045) 1px, transparent 1.2px); background-size: 5px 5px, 11px 11px; background-position: 0 0, 2px 3px; }

/* Cyberpunk: neon on near-black, chamfered controls, faint scanlines. No motion in the text. */
.reader[data-theme="cyberpunk"] .scroller { background-image: repeating-linear-gradient(0deg, rgb(255 255 255 / 0.022) 0 1px, transparent 1px 3px); }
.reader[data-theme="cyberpunk"] .toolbar { font-family: var(--display); border-bottom-color: rgb(245 230 10 / 0.25); }
.reader[data-theme="cyberpunk"] .site { letter-spacing: 0.08em; text-transform: uppercase; font-size: 12px; }
.reader[data-theme="cyberpunk"] .progress { box-shadow: 0 0 8px #ff2a6d, 0 0 2px #ff2a6d; }
.reader[data-theme="cyberpunk"] :is(button, select) { border-radius: 0; border-color: #34344a; clip-path: polygon(0 0, calc(100% - 7px) 0, 100% 7px, 100% 100%, 7px 100%, 0 calc(100% - 7px)); }
.reader[data-theme="cyberpunk"] :is(button, select):focus-visible { outline: none; box-shadow: inset 0 0 0 2px #3fe4ff; }
.reader[data-theme="cyberpunk"] button[aria-pressed="true"], .reader[data-theme="cyberpunk"] button[aria-expanded="true"] { border-color: #f5e60a; color: #f5e60a; box-shadow: inset 0 0 0 1px #f5e60a; }
.reader[data-theme="cyberpunk"] :is(.panel, .toc) { border-radius: 0; border-color: rgb(245 230 10 / 0.35); box-shadow: 0 0 0 1px rgb(0 0 0 / 0.6), 0 10px 30px rgb(0 0 0 / 0.6), inset 3px 0 0 rgb(245 230 10 / 0.6); }
.reader[data-theme="cyberpunk"] .label { font-family: var(--display); text-transform: uppercase; letter-spacing: 0.1em; font-size: 11px; }
.reader[data-theme="cyberpunk"] header { border-bottom: 1px solid; border-image: linear-gradient(90deg, #f5e60a, #ff2a6d 55%, transparent) 1; }
.reader[data-theme="cyberpunk"] .title { font-family: var(--display); letter-spacing: -0.01em; text-shadow: 0 0 18px rgb(245 230 10 / 0.35); }
.reader[data-theme="cyberpunk"] .meta { font-family: var(--display); text-transform: uppercase; letter-spacing: 0.1em; font-size: 0.68em; }
.reader[data-theme="cyberpunk"] .content :is(h1, h2, h3, h4, h5, h6) { font-family: var(--display); letter-spacing: -0.005em; }
.reader[data-theme="cyberpunk"] .content h2 { padding-inline-start: 0.6em; box-shadow: inset 3px 0 0 #3fe4ff; }
.reader[data-theme="cyberpunk"] .content a:hover { text-shadow: 0 0 10px rgb(63 228 255 / 0.6); }
.reader[data-theme="cyberpunk"] .content blockquote { background: rgb(255 79 139 / 0.06); padding: 0.6em 1em; font-style: normal; }
.reader[data-theme="cyberpunk"] .content pre { border-radius: 0; box-shadow: inset 2px 0 0 #3fe4ff; border: 1px solid #262636; }
.reader[data-theme="cyberpunk"] .content :not(pre) > code { color: #3fe4ff; background: rgb(63 228 255 / 0.08); }
.reader[data-theme="cyberpunk"] .content img { border-radius: 0; }
.reader[data-theme="cyberpunk"] .content hr { border-top: 1px solid; border-image: linear-gradient(90deg, transparent, #ff2a6d, transparent) 1; }
.reader[data-theme="cyberpunk"] .toc button[aria-current="true"] { box-shadow: inset 2px 0 0 #f5e60a; }

@media (prefers-reduced-motion: no-preference) {
  .progress { transition: transform 80ms linear; }
  .reader[data-focus] .content :is(p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, figure, dt, dd, table) { transition: opacity 180ms ease; }
}
@media print { .toolbar, .panel, .toc, .speech, .ruler, .progress { display: none; } .scroller { overflow: visible; } .content * { opacity: 1 !important; } }
`;

export const NOTICE_CSS = `
:host { all: initial; }
.notice { display: flex; align-items: center; gap: 10px; max-width: 420px; padding: 12px 14px; border-radius: 10px;
  background: #1f2128; color: #f4f4f5; font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; box-shadow: 0 8px 24px rgb(0 0 0 / 0.3); }
strong { white-space: nowrap; }
button { font: inherit; color: inherit; background: transparent; border: 0; cursor: pointer; font-size: 18px; padding: 0 4px; }
`;
