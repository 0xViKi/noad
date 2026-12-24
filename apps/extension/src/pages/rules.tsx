/**
 * Dashboard Rules: the "My filters" editor and the rule simulator.
 *
 * The editor checks every line the same way a save does (errors stop a save,
 * warnings do not), explains the rule at the cursor, folds `!## ` groups and
 * keeps the last saved versions. The simulator asks the background which rule
 * decides a request, per build, and can test unsaved rules without saving them.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import {
  type LineProblem,
  type MyFiltersView,
  RESOURCE_TYPES,
  type ResourceType,
  type SimulationResult,
} from '@noad/shared-types';
import { checkRulesText, explainRule, isCommentLine } from '@noad/simulator/user-rules';
import { Button, Panel } from '@noad/ui-components';
import {
  createRulesEditor,
  goToLine,
  groupOutline,
  openSearchPanel,
  redo,
  replaceText,
  toggleComment,
  undo,
} from './rules-editor.ts';
import { rpc } from './shared/rpc.ts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Rules in `text` that are not in `saved`: what "test unsaved changes" adds. */
export function unsavedRules(text: string, saved: string): string {
  const old = new Set(
    saved
      .split(/\r?\n/)
      .filter((l) => !isCommentLine(l))
      .map((l) => l.trim()),
  );
  return text
    .split(/\r?\n/)
    .filter((l) => !isCommentLine(l))
    .map((l) => l.trim())
    .filter((l) => !old.has(l))
    .join('\n');
}

interface Explained {
  line: number;
  text: string;
  kind: string;
  lines: string[];
}

export function RulesPage() {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [saved, setSaved] = useState<MyFiltersView | null>(null);
  const [text, setText] = useState('');
  const [problems, setProblems] = useState<LineProblem[]>([]);
  const [rules, setRules] = useState(0);
  const [outline, setOutline] = useState<{ title: string; line: number }[]>([]);
  const [explained, setExplained] = useState<Explained | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const savedText = saved?.text ?? '';
  const dirty = saved !== null && text !== savedText;
  const errors = problems.filter((p) => p.severity === 'error').length;
  const warnings = problems.length - errors;

  const analyse = useCallback((v: EditorView) => {
    const t = v.state.doc.toString();
    setText(t);
    const check = checkRulesText(t);
    setProblems(check.problems);
    setRules(check.rules);
    setOutline(groupOutline(v.state));
  }, []);

  const explainCursor = useCallback((v: EditorView) => {
    const line = v.state.doc.lineAt(v.state.selection.main.head);
    if (line.text.trim() === '') return setExplained(null);
    const e = explainRule(line.text);
    setExplained({ line: line.number, text: line.text.trim(), kind: e.kind, lines: e.lines });
  }, []);

  const saveRef = useRef<() => void>(() => undefined);

  // Load, then create the editor once.
  useEffect(() => {
    let cancelled = false;
    rpc.call('myFilters.view').then(
      (v) => {
        if (cancelled || !host.current) return;
        setSaved(v);
        const ed = createRulesEditor(host.current, v.text, {
          change: analyse,
          cursor: explainCursor,
          save: () => saveRef.current(),
        });
        view.current = ed;
        analyse(ed);
      },
      (e: unknown) => setError(errorText(e)),
    );
    return () => {
      cancelled = true;
      view.current?.destroy();
      view.current = null;
    };
  }, [analyse, explainCursor]);

  // Rules added elsewhere (picker, logger) while the page is open: reload if nothing is unsaved.
  useEffect(() => {
    const reload = () => {
      if (document.visibilityState !== 'visible' || !view.current || !saved) return;
      if (view.current.state.doc.toString() !== saved.text) return;
      rpc
        .call('myFilters.view')
        .then((v) => {
          if (!view.current || v.text === saved.text) return;
          setSaved(v);
          replaceText(view.current, v.text);
        })
        .catch(() => undefined);
    };
    document.addEventListener('visibilitychange', reload);
    return () => document.removeEventListener('visibilitychange', reload);
  }, [saved]);

  const save = () => {
    const v = view.current;
    if (!v || busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    rpc
      .call('myFilters.save', { text: v.state.doc.toString() })
      .then((r) => {
        if (!r.saved) {
          const first = r.problems.find((p) => p.severity === 'error');
          setError(
            first
              ? `Not saved. Line ${first.line}: ${first.message}`
              : 'Not saved: correct the errors first.',
          );
          return;
        }
        setSaved(r.view);
        // The saved text is normalized (spaces trimmed); show what was saved.
        if (r.view.text !== v.state.doc.toString()) replaceText(v, r.view.text);
        setText(r.view.text);
        setMessage(`Saved ${r.view.rules} rule${r.view.rules === 1 ? '' : 's'}.`);
      })
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };
  useEffect(() => {
    saveRef.current = save;
  });

  const openVersion = (at: number) => {
    setError(null);
    rpc
      .call('myFilters.version', { at })
      .then((r) => {
        if (!view.current) return;
        replaceText(view.current, r.text);
        goToLine(view.current, 1);
        setMessage(`Version from ${new Date(at).toLocaleString()} is in the editor. Save to keep it.`);
      })
      .catch((e: unknown) => setError(errorText(e)));
  };

  const command = (cmd: (v: EditorView) => boolean) => {
    if (view.current) {
      cmd(view.current);
      view.current.focus();
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-text text-2xl font-bold tracking-wider uppercase">Rules</h1>
        <p className="text-muted text-sm">
          Your own rules (the “My filters” list), in Adblock Plus / uBlock Origin syntax. They apply in every
          protection mode and win over the rules in subscription lists. Scriptlet rules (<code>##+js</code>)
          run only from trusted lists.
        </p>
      </header>

      <Panel title={`My filters · ${rules} rule${rules === 1 ? '' : 's'}`}>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Editor">
            <Button onClick={save} disabled={busy || !dirty || errors > 0}>
              Save
            </Button>
            <Button
              variant="secondary"
              disabled={!dirty}
              onClick={() => view.current && replaceText(view.current, savedText)}
            >
              Revert
            </Button>
            <Button variant="secondary" onClick={() => command(undo)}>
              Undo
            </Button>
            <Button variant="secondary" onClick={() => command(redo)}>
              Redo
            </Button>
            <Button variant="secondary" onClick={() => command(openSearchPanel)}>
              Find / replace
            </Button>
            <Button variant="secondary" onClick={() => command(toggleComment)}>
              Comment
            </Button>
            <span className="text-muted ml-auto text-xs" data-testid="editor-status" aria-live="polite">
              {saved === null ? 'Loading…' : dirty ? 'Unsaved changes' : 'Saved'}
              {errors > 0 && ` · ${errors} error${errors === 1 ? '' : 's'}`}
              {warnings > 0 && ` · ${warnings} warning${warnings === 1 ? '' : 's'}`}
            </span>
          </div>
          <div className="grid gap-3 lg:grid-cols-[1fr_14rem]">
            <div ref={host} data-testid="rules-editor" className="min-w-0" />
            <nav aria-label="Groups" className="flex flex-col gap-1 text-sm">
              <h3 className="text-muted text-xs tracking-wider uppercase">Groups</h3>
              {outline.length === 0 && (
                <p className="text-muted text-xs">
                  Start a line with <code>!## </code> and a title to make a group. Groups fold in the editor.
                </p>
              )}
              {outline.map((g) => (
                <button
                  key={`${g.line}`}
                  type="button"
                  className="text-accent truncate text-left hover:underline"
                  onClick={() => view.current && goToLine(view.current, g.line)}
                >
                  {g.title}
                </button>
              ))}
            </nav>
          </div>
          <p className="text-muted text-xs">
            Ctrl+S saves · Ctrl+F finds · Ctrl+/ comments a line · Ctrl+Space shows options after{' '}
            <code>$</code> or <code>:</code> · Ctrl+Z / Ctrl+Shift+Z undo and redo.
          </p>
          {error && (
            <p className="text-crimson text-sm" role="alert">
              {error}
            </p>
          )}
          {message && !error && (
            <p className="text-lime text-sm" role="status">
              {message}
            </p>
          )}
          {explained && (
            <div
              className="border-line border-l-2 pl-3 text-sm"
              data-testid="rule-explanation"
              aria-live="polite"
            >
              <p className="text-muted text-xs">
                Line {explained.line}: <code className="break-all">{explained.text}</code>
              </p>
              {explained.lines.map((l) => (
                <p key={l} className={explained.kind === 'error' ? 'text-crimson' : 'text-text'}>
                  {l}
                </p>
              ))}
            </div>
          )}
          {problems.length > 0 && (
            <ul className="flex flex-col gap-1 text-sm" data-testid="rule-problems">
              {problems.slice(0, 50).map((p) => (
                <li key={`${p.line}-${p.message}`}>
                  <button
                    type="button"
                    className={`${p.severity === 'error' ? 'text-crimson' : 'text-amber'} text-left hover:underline`}
                    onClick={() => view.current && goToLine(view.current, p.line)}
                  >
                    Line {p.line}: {p.message}
                  </button>
                </li>
              ))}
              {problems.length > 50 && <li className="text-muted">and {problems.length - 50} more.</li>}
            </ul>
          )}
        </div>
      </Panel>

      <Simulator draft={dirty ? unsavedRules(text, savedText) : ''} />

      <Panel title="Version history">
        {saved === null || saved.versions.length === 0 ? (
          <p className="text-muted text-sm">
            No earlier versions yet. Each save, and each rule added from the picker or the logger, keeps the
            text it replaced (the last 20).
          </p>
        ) : (
          <ul className="flex flex-col" data-testid="rule-versions">
            {saved.versions.map((ver) => (
              <li
                key={ver.at}
                className="border-line flex items-center justify-between gap-3 border-b py-1.5"
              >
                <span className="text-sm">
                  <span className="text-text">{new Date(ver.at).toLocaleString()}</span>
                  <span className="text-muted">
                    {' '}
                    · {ver.rules} rule{ver.rules === 1 ? '' : 's'} · replaced by: {ver.reason}
                  </span>
                </span>
                <Button variant="secondary" onClick={() => openVersion(ver.at)}>
                  Open in editor
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

const ACTION_WORD: Record<string, string> = {
  none: 'No rule matches',
  allow: 'Allowed',
  allowAllRequests: 'Allowed (the whole page)',
  block: 'Blocked',
  redirect: 'Redirected to a neutral resource',
  modifyHeaders: 'Headers changed',
};

const BUILD_LABEL = {
  firefox: 'Firefox',
  'chromium-full': 'Chromium Full',
  'chromium-standard': 'Chromium Standard',
};

function Simulator({ draft }: { draft: string }) {
  const [url, setUrl] = useState('');
  const [type, setType] = useState<ResourceType>('script');
  const [initiator, setInitiator] = useState('');
  const [useDraft, setUseDraft] = useState(true);
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const draftUsed = useDraft && draft.trim() !== '';

  const runTest = () => {
    setBusy(true);
    setError(null);
    rpc
      .call('rules.simulate', {
        request: { url: url.trim(), type, ...(initiator.trim() ? { initiator: initiator.trim() } : {}) },
        ...(draftUsed ? { draft } : {}),
      })
      .then(setResult)
      .catch((e: unknown) => {
        setResult(null);
        setError(errorText(e));
      })
      .finally(() => setBusy(false));
  };

  const input = 'bg-surface2 border-line text-text border px-2 py-1.5 font-mono text-sm';
  return (
    <Panel title="Test a request">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          runTest();
        }}
      >
        <p className="text-muted text-xs">
          Shows which rule decides a request in this browser, without loading anything. The page address is
          optional; it sets third-party and <code>domain=</code> conditions.
        </p>
        <div className="grid gap-2 sm:grid-cols-[1fr_10rem]">
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-muted">Request address</span>
            <input
              className={input}
              value={url}
              placeholder="https://ads.example/script.js"
              spellCheck={false}
              autoComplete="off"
              maxLength={8192}
              onChange={(e) => setUrl(e.target.value)}
            />
          </label>
          <div className="flex flex-col gap-1 text-xs">
            <label className="text-muted" htmlFor="sim-type">
              Type
            </label>
            <select
              id="sim-type"
              className={input}
              value={type}
              onChange={(e) => setType(e.target.value as ResourceType)}
            >
              {RESOURCE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <label className="flex flex-col gap-1 text-xs sm:col-span-2">
            <span className="text-muted">Page address (optional)</span>
            <input
              className={input}
              value={initiator}
              placeholder="https://news.example/"
              spellCheck={false}
              autoComplete="off"
              maxLength={8192}
              onChange={(e) => setInitiator(e.target.value)}
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={useDraft} onChange={(e) => setUseDraft(e.target.checked)} />
            Include unsaved rules{draft.trim() ? ` (${draft.split('\n').length})` : ' (none)'}
          </label>
          <Button type="submit" disabled={busy || !/^(https?|wss?):\/\//i.test(url.trim())}>
            Test
          </Button>
        </div>
        <p className="text-muted text-xs">
          Unsaved rules are added for the test only. A rule you deleted but did not save still counts until
          you save.
        </p>
      </form>
      {error && (
        <p className="text-crimson mt-3 text-sm" role="alert">
          {error}
        </p>
      )}
      {result && <SimulationView result={result} />}
    </Panel>
  );
}

function SimulationView({ result }: { result: SimulationResult }) {
  return (
    <div className="mt-4 flex flex-col gap-3 text-sm" data-testid="simulation">
      {result.before && (
        <p className="text-amber" data-testid="simulation-before">
          {result.before.text}
        </p>
      )}
      {result.draft && (
        <p className="text-muted text-xs">
          Tested with {result.draft.rules} unsaved rule{result.draft.rules === 1 ? '' : 's'}.
          {result.draft.problems.map((p) => ` Line ${p.line}: ${p.message}`).join('')}
        </p>
      )}
      {Object.entries(result.engine).map(([build, v]) => (
        <div key={build} className="border-line border-l-2 pl-3" data-testid={`verdict-${build}`}>
          <p>
            <span className="text-muted">{BUILD_LABEL[build as keyof typeof BUILD_LABEL]}: </span>
            <strong className="text-text">{ACTION_WORD[v.action]}</strong>
            {v.redirect && <span className="text-muted"> ({v.redirect})</span>}
          </p>
          {v.rule && (
            <p className="text-muted text-xs">
              Rule <code className="text-text break-all">{v.rule.raw}</code> in {v.rule.listId}, line{' '}
              {v.rule.line} ({v.rule.tier}).
            </p>
          )}
          {v.overridden.length > 0 && (
            <p className="text-muted text-xs">
              It wins over:{' '}
              {v.overridden.map((r, i) => (
                <span key={`${r.listId}:${r.line}`}>
                  {i > 0 && ', '}
                  <code className="break-all">{r.raw}</code> ({r.listId})
                </span>
              ))}
            </p>
          )}
          {v.removeParams.length > 0 && (
            <p className="text-muted text-xs">Removes query parameters: {v.removeParams.join(', ')}.</p>
          )}
          {v.csp.length > 0 && <p className="text-muted text-xs">Adds CSP: {v.csp.join('; ')}.</p>}
        </div>
      ))}
      {result.chromium && (
        <div className="border-line border-l-2 pl-3" data-testid="verdict-chromium-standard">
          <p>
            <span className="text-muted">Chromium Standard: </span>
            <strong className="text-text">{ACTION_WORD[result.chromium.action]}</strong>
            <span className="text-muted text-xs">
              {' '}
              (
              {result.chromium.source === 'browser' ? 'answer from the browser' : 'NoAd model of the browser'}
              )
            </span>
          </p>
          {result.chromium.rule && (
            <p className="text-muted text-xs">
              Rule <code className="text-text break-all">{result.chromium.rule.text}</code> in{' '}
              {result.chromium.rule.rulesetId === 'draft'
                ? 'your unsaved rules'
                : result.chromium.rule.rulesetId}
              , priority {result.chromium.rule.priority}.
            </p>
          )}
        </div>
      )}
      {result.notes.length > 0 && (
        <ul className="flex flex-col gap-1" data-testid="simulation-notes">
          {result.notes.map((n) => (
            <li key={`${n.target}:${n.code}:${n.rule ?? ''}`} className="text-amber text-xs">
              {BUILD_LABEL[n.target]}: {n.text}
              {n.rule && (
                <>
                  {' '}
                  (<code className="break-all">{n.rule}</code>)
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
