/**
 * The CodeMirror 6 setup for the "My filters" editor: highlighting, autocomplete,
 * lint (the same checks as a save), group folding, search/replace, comments,
 * undo/redo. Loaded only with the Rules section.
 */
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  type CompletionContext,
  completionKeymap,
} from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, toggleComment } from '@codemirror/commands';
import {
  foldGutter,
  foldKeymap,
  foldService,
  HighlightStyle,
  StreamLanguage,
  syntaxHighlighting,
} from '@codemirror/language';
import { type Diagnostic, linter, lintGutter, lintKeymap } from '@codemirror/lint';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { EditorState, type Extension } from '@codemirror/state';
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import {
  checkRulesText,
  groupTitle,
  NETWORK_OPTIONS,
  PROCEDURAL_OPERATORS,
} from '@noad/simulator/user-rules';
import { completionContext, lineSpans, type Span } from './shared/rule-syntax.ts';

interface LineState {
  spans: Span[];
  i: number;
}

const filterLanguage = StreamLanguage.define<LineState>({
  name: 'adblock-filters',
  startState: () => ({ spans: [], i: 0 }),
  copyState: (s) => ({ spans: s.spans, i: s.i }),
  token(stream, state) {
    if (stream.sol()) {
      state.spans = lineSpans(stream.string);
      state.i = 0;
    }
    while (state.i < state.spans.length && state.spans[state.i]!.end <= stream.pos) state.i++;
    const span = state.spans[state.i];
    if (!span) {
      stream.skipToEnd();
      return null;
    }
    stream.pos = span.end;
    return span.style;
  },
  languageData: { commentTokens: { line: '!' } },
});

const highlight = HighlightStyle.define([
  { tag: tags.comment, color: 'var(--noad-muted)', fontStyle: 'italic' },
  { tag: tags.heading, color: 'var(--noad-volt)', fontWeight: '700' },
  { tag: tags.keyword, color: 'var(--noad-magenta)', fontWeight: '600' },
  { tag: tags.operator, color: 'var(--noad-cyan)' },
  { tag: tags.regexp, color: 'var(--noad-amber)' },
  { tag: tags.attributeName, color: 'var(--noad-lime)' },
  { tag: tags.string, color: 'var(--noad-amber)' },
  { tag: tags.propertyName, color: 'var(--noad-cyan)' },
  { tag: tags.punctuation, color: 'var(--noad-muted)' },
]);

const theme = EditorView.theme({
  '&': {
    backgroundColor: 'var(--noad-surface2)',
    color: 'var(--noad-text)',
    fontSize: '13px',
    border: '1px solid var(--noad-line)',
  },
  '&.cm-focused': { outline: '2px solid var(--noad-accent)' },
  '.cm-scroller': { fontFamily: 'var(--noad-font-mono)', minHeight: '16rem', maxHeight: '32rem' },
  '.cm-content': { caretColor: 'var(--noad-volt)' },
  '.cm-cursor': { borderLeftColor: 'var(--noad-volt)' },
  '.cm-gutters': {
    backgroundColor: 'var(--noad-surface)',
    color: 'var(--noad-muted)',
    borderRight: '1px solid var(--noad-line)',
  },
  '.cm-activeLine, .cm-activeLineGutter': {
    backgroundColor: 'color-mix(in srgb, var(--noad-line) 45%, transparent)',
  },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'color-mix(in srgb, var(--noad-accent) 30%, transparent)',
  },
  '.cm-panels': { backgroundColor: 'var(--noad-surface)', color: 'var(--noad-text)' },
  '.cm-panels input, .cm-panels button': { color: 'var(--noad-text)' },
  '.cm-textfield': { backgroundColor: 'var(--noad-surface2)', border: '1px solid var(--noad-line)' },
  '.cm-tooltip': {
    backgroundColor: 'var(--noad-surface)',
    color: 'var(--noad-text)',
    border: '1px solid var(--noad-line)',
  },
  '.cm-tooltip-autocomplete ul li[aria-selected]': {
    backgroundColor: 'var(--noad-volt)',
    color: 'var(--noad-onVolt)',
  },
});

function complete(ctx: CompletionContext) {
  const line = ctx.state.doc.lineAt(ctx.pos);
  const before = line.text.slice(0, ctx.pos - line.from);
  const where = completionContext(before);
  if (!where) return null;
  if (where.word === '' && !ctx.explicit && !/[$,]$/.test(before)) return null;
  const items = where.kind === 'option' ? NETWORK_OPTIONS : PROCEDURAL_OPERATORS;
  return {
    from: line.from + where.from,
    options: items.map((o) => ({
      label: o.label,
      info: o.info,
      type: where.kind === 'option' ? 'property' : 'function',
    })),
    validFor: where.kind === 'option' ? /^[a-z-]*=?$/i : /^:[a-z-]*\(?$/i,
  };
}

/** The same checks the background runs on save, as editor diagnostics. */
const lint = linter(
  (view) => {
    const doc = view.state.doc;
    return checkRulesText(doc.toString()).problems.map((p): Diagnostic => {
      const line = doc.line(Math.min(p.line, doc.lines));
      return { from: line.from, to: line.to, severity: p.severity, message: p.message, source: 'NoAd' };
    });
  },
  { delay: 300 },
);

/** `!## Title` starts a group: it folds to the line before the next group. */
const groups = foldService.of((state, from) => {
  const line = state.doc.lineAt(from);
  if (groupTitle(line.text) === null) return null;
  let last = line;
  for (let n = line.number + 1; n <= state.doc.lines; n++) {
    const next = state.doc.line(n);
    if (groupTitle(next.text) !== null) break;
    last = next;
  }
  return last.number === line.number ? null : { from: line.to, to: last.to };
});

/** Group headers with their line numbers (the outline beside the editor). */
export function groupOutline(state: EditorState): { title: string; line: number }[] {
  const out: { title: string; line: number }[] = [];
  for (let n = 1; n <= state.doc.lines; n++) {
    const title = groupTitle(state.doc.line(n).text);
    if (title !== null) out.push({ title, line: n });
  }
  return out;
}

export function createRulesEditor(
  parent: HTMLElement,
  text: string,
  on: { change(view: EditorView): void; cursor(view: EditorView): void; save(): void },
): EditorView {
  const extensions: Extension[] = [
    lineNumbers(),
    foldGutter(),
    lintGutter(),
    highlightActiveLine(),
    highlightActiveLineGutter(),
    drawSelection(),
    history({ minDepth: 500 }),
    closeBrackets(),
    filterLanguage,
    syntaxHighlighting(highlight),
    groups,
    lint,
    autocompletion({ override: [complete], icons: false }),
    search({ top: true }),
    highlightSelectionMatches(),
    EditorState.allowMultipleSelections.of(true),
    EditorView.contentAttributes.of({ 'aria-label': 'My filters', spellcheck: 'false' }),
    theme,
    keymap.of([
      {
        key: 'Mod-s',
        run: () => {
          on.save();
          return true;
        },
      },
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...historyKeymap,
      ...searchKeymap,
      ...foldKeymap,
      ...completionKeymap,
      ...lintKeymap,
    ]),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) on.change(u.view);
      if (u.docChanged || u.selectionSet) on.cursor(u.view);
    }),
  ];
  return new EditorView({ parent, state: EditorState.create({ doc: text, extensions }) });
}

/** Replaces the whole text as one change (undo brings the old text back). */
export function replaceText(view: EditorView, text: string): void {
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
}

export function goToLine(view: EditorView, line: number): void {
  const l = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines)));
  view.dispatch({ selection: { anchor: l.from }, scrollIntoView: true });
  view.focus();
}

export { toggleComment };
export { openSearchPanel } from '@codemirror/search';
export { redo, undo } from '@codemirror/commands';
