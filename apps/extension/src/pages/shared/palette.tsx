/**
 * Dashboard command palette (Ctrl+K / ⌘K): go to a section, run an action,
 * or search lists, rules, blocked domains, sites, activity and the logger.
 * Data is read from the background when the palette opens; nothing leaves
 * the device.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { MODES } from '@noad/shared-types';
import { type SearchItem, rankMatches } from '@noad/ui-components';
import { rpc } from './rpc.ts';

export interface PaletteItem extends SearchItem {
  run: () => void | Promise<unknown>;
}

const settle = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);
const go = (section: string) => () => {
  window.location.hash = section;
};

/** Everything the palette can find, read fresh from the background. */
async function collect(sections: readonly { id: string; label: string }[]): Promise<PaletteItem[]> {
  const [protection, lists, rules, details, activity, logger] = await Promise.all([
    settle(rpc.call('protection.get')),
    settle(rpc.call('lists.get')),
    settle(rpc.call('myFilters.get')),
    settle(rpc.call('stats.details')),
    settle(rpc.call('activity.read')),
    settle(rpc.call('logger.read', { since: 0 })),
  ]);
  const items: PaletteItem[] = sections.map((s) => ({
    id: `go:${s.id}`,
    group: 'Go to',
    label: s.label,
    run: go(s.id),
  }));
  if (protection) {
    const on = protection.settings.enabled;
    items.push({
      id: 'act:power',
      group: 'Action',
      label: on ? 'Turn NoAd off everywhere' : 'Turn NoAd on',
      run: () => rpc.call('protection.update', { enabled: !on }),
    });
    for (const mode of MODES) {
      if (mode === protection.settings.mode) continue;
      items.push({
        id: `act:mode:${mode}`,
        group: 'Action',
        label: `Set protection mode: ${mode[0]!.toUpperCase()}${mode.slice(1)}`,
        run: () => rpc.call('protection.update', { mode }),
      });
    }
    for (const host of protection.settings.pausedSites)
      items.push({ id: `site:paused:${host}`, group: 'Site', label: host, hint: 'Paused', run: go('sites') });
    for (const site of protection.settings.sites ?? [])
      items.push({
        id: `site:${site.host}`,
        group: 'Site',
        label: site.host,
        hint: 'Site settings',
        run: go('sites'),
      });
  }
  for (const l of lists?.lists ?? [])
    items.push({
      id: `list:${l.id}`,
      group: 'List',
      label: l.title,
      hint: `${l.enabled ? (l.inUse ? 'In use' : 'Not used in this mode') : 'Off'}${l.kind === 'custom' ? ' · yours' : ''}`,
      run: go('lists'),
    });
  for (const r of rules?.filters ?? [])
    items.push({ id: `rule:${r}`, group: 'Rule', label: r, hint: 'My filters', run: go('rules') });
  const domains = new Map<string, string>();
  for (const d of details?.topDomains ?? []) domains.set(d.domain, `Blocked ${d.count} times`);
  for (const d of details?.topTrackers ?? []) domains.set(d.domain, `Tracker · blocked ${d.count} times`);
  for (const [domain, hint] of domains)
    items.push({ id: `domain:${domain}`, group: 'Domain', label: domain, hint, run: go('dns') });
  for (const e of (activity ?? []).slice(0, 100))
    items.push({
      id: `activity:${e.id}`,
      group: 'Activity',
      label: e.title,
      hint: e.detail,
      run: go('activity'),
    });
  const seen = new Set<string>();
  for (const e of (logger?.entries ?? []).slice(-300).reverse()) {
    let host: string;
    try {
      host = new URL(e.url).hostname;
    } catch {
      continue;
    }
    const key = `${host}|${e.outcome}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      id: `log:${key}`,
      group: 'Logger',
      label: host,
      hint: `${e.outcome} · ${e.type}`,
      run: go('logger'),
    });
  }
  return items;
}

/**
 * `openSignal` increases each time the palette should open; the dialog
 * closes itself (Esc, a choice), so there is no open state to keep in step.
 */
export function CommandPalette({
  openSignal,
  sections,
}: {
  openSignal: number;
  sections: readonly { id: string; label: string }[];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<PaletteItem[] | null>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  const reset = () => {
    setQuery('');
    setActive(0);
    setItems(null);
    setMessage(null);
  };
  useEffect(() => {
    const d = dialog.current;
    if (!d || openSignal === 0 || d.open) return;
    reset();
    d.showModal();
    collect(sections).then(setItems, () => setItems([]));
  }, [openSignal, sections]);
  const onClose = () => dialog.current?.close();

  const results = useMemo(() => rankMatches(items ?? [], query, 40), [items, query]);
  // The results can shrink (or still be loading) after a key press: keep the selection on one.
  const current = Math.max(0, Math.min(active, results.length - 1));

  const choose = (item: PaletteItem | undefined) => {
    if (!item) return;
    void Promise.resolve(item.run()).then(
      () => {
        setMessage(item.group === 'Action' ? `Done: ${item.label}` : null);
        if (item.group !== 'Action') onClose();
        else collect(sections).then(setItems, () => undefined);
      },
      (e: unknown) => setMessage(e instanceof Error ? e.message : String(e)),
    );
  };

  return (
    <dialog
      ref={dialog}
      aria-label="Command palette"
      className="bg-surface text-text border-line m-auto mt-[12vh] w-[min(40rem,92vw)] border p-0 shadow-2xl backdrop:bg-black/50"
      onClose={() => {
        // Chromium can deliver a late `close` (Esc) after the palette is open again: keep that state.
        if (!dialog.current?.open) reset();
      }}
    >
      <div className="flex flex-col">
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-results"
          aria-activedescendant={results[current] ? `palette-${current}` : undefined}
          aria-label="Search NoAd or type a command"
          placeholder="Search lists, rules, domains, sites, activity… or type a command"
          className="bg-surface2 border-line text-text w-full border-b px-4 py-3 text-sm outline-none"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive(Math.max(0, Math.min(current + 1, results.length - 1)));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive(Math.max(current - 1, 0));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              choose(results[current]);
            }
          }}
        />
        {message && (
          <p className="text-muted border-line border-b px-4 py-2 text-xs" role="status">
            {message}
          </p>
        )}
        <ul
          id="palette-results"
          role="listbox"
          aria-label="Results"
          className="max-h-[50vh] overflow-auto py-1"
        >
          {items === null && <li className="text-muted px-4 py-2 text-sm">Loading…</li>}
          {items !== null && results.length === 0 && (
            <li className="text-muted px-4 py-2 text-sm">Nothing found for “{query}”.</li>
          )}
          {results.map((r, i) => (
            <li
              key={r.id}
              id={`palette-${i}`}
              role="option"
              aria-selected={i === current}
              className={`flex cursor-pointer items-baseline gap-3 px-4 py-1.5 text-sm ${
                i === current ? 'bg-surface2' : ''
              }`}
              onMouseMove={() => setActive(i)}
              onClick={() => choose(r)}
            >
              <span className="text-muted w-16 shrink-0 text-[11px] tracking-wider uppercase">{r.group}</span>
              <span className="text-text min-w-0 truncate font-mono text-xs">{r.label}</span>
              {r.hint && <span className="text-muted ml-auto shrink-0 truncate pl-2 text-xs">{r.hint}</span>}
            </li>
          ))}
        </ul>
        <p className="text-muted border-line border-t px-4 py-2 text-[11px]">
          ↑ ↓ to move · Enter to open · Esc to close
        </p>
      </div>
    </dialog>
  );
}
