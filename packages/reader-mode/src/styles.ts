/** Reader view styles. System font stacks only: no web fonts load into the page. */

export const READER_CSS = `
:host { all: initial; }
.reader {
  --size: 19px; --leading: 1.6;
  --bg: #ffffff; --fg: #1b1b1f; --muted: #5d5f66; --rule: #e2e3e8; --link: #1a56c4; --bar: #2f6fed; --panel: #f6f7f9; --code: #f1f2f5;
  position: fixed; inset: 0; display: flex; flex-direction: column;
  background: var(--bg); color: var(--fg); color-scheme: light;
  font: 16px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
}
.reader[data-theme="dark"] { --bg: #17181c; --fg: #e4e4e7; --muted: #a1a1aa; --rule: #2e3037; --link: #8ab4ff; --bar: #8ab4ff; --panel: #212329; --code: #24262c; color-scheme: dark; }
.reader[data-theme="sepia"] { --bg: #f4ecd8; --fg: #4b3a2a; --muted: #7a6650; --rule: #e0d3b6; --link: #8a4b0f; --bar: #a0601d; --panel: #ece1c7; --code: #ebdfc4; }
@media (prefers-color-scheme: dark) {
  .reader[data-theme="auto"] { --bg: #17181c; --fg: #e4e4e7; --muted: #a1a1aa; --rule: #2e3037; --link: #8ab4ff; --bar: #8ab4ff; --panel: #212329; --code: #24262c; color-scheme: dark; }
}
.progress { position: absolute; top: 0; left: 0; right: 0; height: 3px; background: var(--bar); transform-origin: 0 50%; transform: scaleX(0); z-index: 3; }
.toolbar { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--rule); background: var(--bg); flex: none; }
.site { flex: 1; text-align: center; color: var(--muted); font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
button { font: inherit; color: inherit; background: transparent; border: 1px solid var(--rule); border-radius: 6px; cursor: pointer; padding: 4px 10px; }
button:hover { background: var(--panel); }
button:focus-visible, .scroller:focus-visible, input:focus-visible, a:focus-visible { outline: 2px solid var(--bar); outline-offset: 2px; }
button.icon { min-width: 36px; height: 32px; font-size: 18px; line-height: 1; }
button.aa { font-family: Georgia, serif; font-size: 16px; }
button[aria-pressed="true"] { border-color: var(--bar); box-shadow: inset 0 0 0 1px var(--bar); }
.panel { position: absolute; top: 49px; right: 12px; z-index: 2; width: min(360px, calc(100vw - 24px)); background: var(--panel); border: 1px solid var(--rule); border-radius: 10px; padding: 12px; box-shadow: 0 8px 24px rgb(0 0 0 / 0.18); display: grid; gap: 10px; }
.panel[hidden] { display: none; }
.row { display: grid; gap: 6px; font-size: 13px; }
.label { color: var(--muted); }
.choices { display: flex; flex-wrap: wrap; gap: 6px; }
.choice { font-size: 13px; }
.theme-light { background: #fff; color: #1b1b1f; } .theme-dark { background: #17181c; color: #e4e4e7; } .theme-sepia { background: #f4ecd8; color: #4b3a2a; }
.fontFamily-serif { font-family: Charter, "Bitstream Charter", "Sitka Text", Cambria, Georgia, serif; }
.fontFamily-mono { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; }
.stepper { display: flex; align-items: center; gap: 8px; }
.stepper .value { min-width: 48px; text-align: center; font-variant-numeric: tabular-nums; }
.check { display: flex; align-items: center; gap: 6px; }
.scroller { flex: 1; overflow-y: auto; overscroll-behavior: contain; outline: none; }
main { box-sizing: border-box; margin: 0 auto; padding: 32px 20px 96px; max-width: 68ch; }
.reader[data-width="narrow"] main { max-width: 56ch; }
.reader[data-width="wide"] main { max-width: 88ch; }
article { font-size: var(--size); line-height: var(--leading); font-family: Charter, "Bitstream Charter", "Sitka Text", Cambria, Georgia, serif; overflow-wrap: break-word; }
main { font-size: var(--size); }
.reader[data-font="sans"] article { font-family: "Helvetica Neue", Arial, "Noto Sans", "Liberation Sans", sans-serif; }
.reader[data-font="system"] article { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.reader[data-font="mono"] article { font-family: ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace; }
header { margin-bottom: 1.5em; border-bottom: 1px solid var(--rule); padding-bottom: 1em; }
.title { font-size: 1.9em; line-height: 1.2; margin: 0 0 0.4em; }
.meta { color: var(--muted); font-size: 0.8em; margin: 0; }
.content h1, .content h2, .content h3, .content h4 { line-height: 1.3; margin: 1.6em 0 0.6em; }
.content h1 { font-size: 1.5em; } .content h2 { font-size: 1.3em; } .content h3 { font-size: 1.15em; }
.content p, .content ul, .content ol, .content blockquote, .content pre, .content table, .content figure, .content dl { margin: 0 0 1em; }
.content a { color: var(--link); }
.content img { display: block; max-width: 100%; height: auto; margin: 0 auto; border-radius: 4px; }
.reader[data-images="small"] .content img { max-width: 50%; }
.reader[data-images="none"] .content img, .reader[data-images="none"] .content figure { display: none; }
.content figure { margin-inline: 0; }
.content figcaption { color: var(--muted); font-size: 0.8em; margin-top: 0.4em; text-align: center; }
.content blockquote { border-inline-start: 3px solid var(--rule); padding-inline-start: 1em; color: var(--muted); margin-inline: 0; }
.content pre { background: var(--code); padding: 12px; border-radius: 6px; overflow-x: auto; font-size: 0.85em; line-height: 1.45; }
.content code { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; font-size: 0.9em; }
.content pre code { font-size: inherit; }
.content table { border-collapse: collapse; display: block; overflow-x: auto; font-size: 0.85em; }
.content th, .content td { border: 1px solid var(--rule); padding: 6px 10px; text-align: start; vertical-align: top; }
.content caption { color: var(--muted); font-size: 0.9em; padding: 4px; }
.content hr { border: 0; border-top: 1px solid var(--rule); }
footer { margin-top: 3em; padding-top: 1em; border-top: 1px solid var(--rule); color: var(--muted); font-size: 0.8em; }
footer a { color: var(--link); }
@media (prefers-reduced-motion: no-preference) { .progress { transition: transform 80ms linear; } }
@media print { .toolbar, .panel, .progress { display: none; } .scroller { overflow: visible; } }
`;

export const NOTICE_CSS = `
:host { all: initial; }
.notice { display: flex; align-items: center; gap: 10px; max-width: 420px; padding: 12px 14px; border-radius: 10px;
  background: #1f2128; color: #f4f4f5; font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; box-shadow: 0 8px 24px rgb(0 0 0 / 0.3); }
strong { white-space: nowrap; }
button { font: inherit; color: inherit; background: transparent; border: 0; cursor: pointer; font-size: 18px; padding: 0 4px; }
`;
