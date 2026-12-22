/**
 * Element picker UI. The page script frames this page and sends it a
 * MessagePort together with the session token; the token is also in this
 * page's address (#token), which the web page cannot read. A port that
 * comes without the right token is ignored. Saving goes to the background
 * with the token: the background checks it, the tab and the site again.
 */
import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { PageToUi, PickedMessage, TestedMessage, UiToPage } from '@noad/cosmetic-engine/picker-page';
import { registrableDomain } from '@noad/filter-engine';
import type { CosmeticScope } from '@noad/shared-types';
import { applyTheme, Button, Wordmark } from '@noad/ui-components';
import { rpc } from './shared/rpc.ts';
import './styles.css';

const token = location.hash.slice(1);
// Keep the token out of the address bar, history and later reads.
history.replaceState(null, '', location.pathname);

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The selector part of a cosmetic filter (`host##selector`), or null for a network filter. */
function cosmeticBody(filter: string): string | null {
  const i = filter.indexOf('##');
  return i === -1 ? null : filter.slice(i + 2).trim();
}

/**
 * The page script's port. Listened for before React renders: the page script
 * sends it as soon as this frame loads.
 */
let port: MessagePort | null = null;
const portListeners = new Set<(m: PageToUi) => void>();
const early: PageToUi[] = [];
window.addEventListener('message', (e: MessageEvent) => {
  const data = e.data as { noadPicker?: unknown } | null;
  if (port !== null || e.source !== parent || token === '' || data?.noadPicker !== token) return;
  const p = e.ports[0];
  if (p === undefined) return;
  port = p;
  p.onmessage = (m: MessageEvent<PageToUi>) => {
    if (portListeners.size === 0) early.push(m.data);
    for (const l of portListeners) l(m.data);
  };
});

function usePort(): [PageToUi | null, (m: UiToPage) => void, TestedMessage | null] {
  const [state, setState] = useState<PageToUi | null>(null);
  const [tested, setTested] = useState<TestedMessage | null>(null);
  useEffect(() => {
    const on = (m: PageToUi) => {
      if (m.type === 'tested') setTested(m);
      else {
        setTested(null);
        setState(m);
      }
    };
    portListeners.add(on);
    for (const m of early.splice(0)) on(m);
    return () => {
      portListeners.delete(on);
    };
  }, []);
  const send = useCallback((m: UiToPage) => port?.postMessage(m), []);
  return [state, send, tested];
}

function Editor({
  picked,
  send,
  tested,
}: {
  picked: PickedMessage;
  send: (m: UiToPage) => void;
  tested: TestedMessage | null;
}) {
  const first = picked.candidates[0]?.selector;
  const [scope, setScope] = useState<CosmeticScope>('site');
  const scopeHost = (s: CosmeticScope) =>
    s === 'all' ? '' : s === 'domain' ? registrableDomain(picked.host) : picked.host;
  const [filter, setFilter] = useState(first ? `${picked.host}##${first}` : '');
  /** Sets the site part of a cosmetic filter to the chosen scope. */
  const withScope = (text: string, s: CosmeticScope) => {
    const sel = cosmeticBody(text);
    return sel === null ? text : `${scopeHost(s)}##${sel}`;
  };
  const pick = (selector: string) => setFilter(`${scopeHost(scope)}##${selector}`);
  const [preview, setPreview] = useState(false);
  /** The selector the user confirmed to hide main content for. */
  const [confirmedFor, setConfirmedFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const body = cosmeticBody(filter);

  useEffect(() => {
    if (body !== null && body !== '') send({ type: 'test', selector: body });
  }, [body, send]);
  useEffect(() => {
    send({ type: 'preview', selector: preview && body ? body : null });
  }, [preview, body, send]);
  const confirmMain = body !== null && confirmedFor === body;

  const current = tested !== null && tested.selector === body ? tested : null;
  const blocked =
    body !== null &&
    (current === null || current.count <= 0 || current.root || (current.main && !confirmMain));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const generic = body !== null && filter.trim().startsWith('##');
      const r = await rpc.call('picker.save', { token, filter, ...(generic ? { generic: true } : {}) });
      setSaved(r.filter);
      setPreview(false);
      if (body !== null) send({ type: 'saved', selector: body });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const undo = async () => {
    if (saved === null) return;
    setBusy(true);
    setError(null);
    try {
      await rpc.call('picker.undo', { token, filter: saved });
      setSaved(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (saved !== null) {
    return (
      <div className="flex flex-col gap-3" data-testid="picker-saved">
        <p className="text-lime text-sm">Saved to My filters.</p>
        <code className="bg-surface2 block font-mono text-xs break-all p-2">{saved}</code>
        <p className="text-muted text-xs">Remove it any time in the dashboard: Lists, My filters.</p>
        <div className="flex gap-2">
          <Button variant="secondary" disabled={busy} onClick={() => void undo()} data-testid="picker-undo">
            Undo
          </Button>
          <Button variant="secondary" onClick={() => send({ type: 'repick' })}>
            Pick another
          </Button>
          <Button onClick={() => send({ type: 'close' })}>Done</Button>
        </div>
        {error && (
          <p className="text-crimson text-xs" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-xs">
        <span className="text-muted tracking-wider uppercase">Filter</span>
        <textarea
          className="bg-surface2 text-text border-line min-h-16 border p-2 font-mono text-xs break-all"
          value={filter}
          spellCheck={false}
          onChange={(e) => setFilter(e.target.value)}
          data-testid="picker-filter"
        />
      </label>
      <p className="text-xs" data-testid="picker-count" role="status">
        {body === null ? (
          'Network filter: blocks the request on later loads.'
        ) : current === null ? (
          'Testing…'
        ) : current.count < 0 ? (
          <span className="text-crimson">Invalid selector.</span>
        ) : current.count === 0 ? (
          <span className="text-amber">Matches nothing on this page.</span>
        ) : (
          `Matches ${current.count} element${current.count === 1 ? '' : 's'}.`
        )}
      </p>
      {current?.root && (
        <p className="text-crimson text-xs">This hides the whole page. Pick a smaller element.</p>
      )}
      {current?.main && !current.root && (
        <label className="text-amber flex items-start gap-2 text-xs">
          <input
            type="checkbox"
            checked={confirmMain}
            onChange={(e) => setConfirmedFor(e.target.checked ? body : null)}
            data-testid="picker-confirm-main"
          />
          This hides the page's main content. Save it anyway.
        </label>
      )}
      {picked.candidates.length > 1 && (
        <div className="flex flex-col gap-1">
          <span className="text-muted text-xs tracking-wider uppercase">Other selectors</span>
          <ul className="flex max-h-32 flex-col gap-1 overflow-auto" data-testid="picker-candidates">
            {picked.candidates.map((c) => (
              <li key={c.selector}>
                <button
                  type="button"
                  className="hover:bg-surface2 w-full truncate text-left font-mono text-xs"
                  title={c.selector}
                  onClick={() => pick(c.selector)}
                >
                  <span className="text-muted">{c.count}×</span> {c.selector}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {picked.network.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-muted text-xs tracking-wider uppercase">Block the request instead</span>
          <ul className="flex flex-col gap-1" data-testid="picker-network">
            {picked.network.map((n) => (
              <li key={n}>
                <button
                  type="button"
                  className="hover:bg-surface2 w-full truncate text-left font-mono text-xs"
                  title={n}
                  onClick={() => setFilter(n)}
                >
                  {n}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {body !== null && (
        <div className="flex flex-col gap-1">
          <span className="text-muted text-xs tracking-wider uppercase">Hide on</span>
          <div className="flex gap-1" role="radiogroup" aria-label="Where to hide" data-testid="picker-scope">
            {(
              [
                ['site', picked.host],
                ['domain', `All of ${registrableDomain(picked.host)}`],
                ['all', 'All sites'],
              ] as const
            ).map(([s, label]) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={scope === s}
                className={`border-line truncate border px-2 py-1 text-xs ${scope === s ? 'border-volt bg-volt/15 text-text' : 'text-muted hover:bg-surface2'}`}
                title={label}
                onClick={() => {
                  setScope(s);
                  setFilter((f) => withScope(f, s));
                }}
                data-testid={`picker-scope-${s}`}
              >
                {label}
              </button>
            ))}
          </div>
          {scope === 'all' && (
            <p className="text-amber text-xs">
              All sites: this selector hides matching elements on every site.
            </p>
          )}
        </div>
      )}
      <div>
        <Button
          variant="secondary"
          disabled={body === null || body === ''}
          aria-pressed={preview}
          onClick={() => setPreview((p) => !p)}
          data-testid="picker-preview"
        >
          {preview ? 'Stop preview' : 'Preview'}
        </Button>
      </div>
      {error && (
        <p className="text-crimson text-xs" role="alert" data-testid="picker-error">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          disabled={busy || blocked || filter.trim() === ''}
          onClick={() => void save()}
          data-testid="picker-save"
        >
          Save
        </Button>
        <Button variant="secondary" onClick={() => send({ type: 'repick' })}>
          Pick again
        </Button>
        <Button variant="secondary" onClick={() => send({ type: 'close' })}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function Picker() {
  const [state, send, tested] = usePort();
  return (
    <main className="bg-surface text-text border-line flex h-screen flex-col gap-3 overflow-auto border p-3">
      <div className="flex items-center justify-between">
        <Wordmark />
        <button
          type="button"
          className="text-muted hover:text-text text-xs"
          onClick={() => send({ type: 'close' })}
          aria-label="Close the picker"
        >
          ✕
        </button>
      </div>
      {state === null ? (
        <p className="text-muted text-sm">Connecting…</p>
      ) : state.type === 'picking' ? (
        <p className="text-sm" data-testid="picker-hint">
          Click the element to hide.{' '}
          <span className="text-muted">↑ selects the parent, ↓ goes back, Esc quits.</span>
        </p>
      ) : state.type === 'picked' ? (
        <Editor key={state.candidates[0]?.selector ?? ''} picked={state} send={send} tested={tested} />
      ) : null}
    </main>
  );
}

applyTheme('dark');
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Picker />
  </StrictMode>,
);
