/**
 * NoAd backup import preview (Dashboard → Import/Export): what a backup file
 * changes compared with the current settings, before anything is replaced.
 * Pure: the background compares, the dashboard shows the report.
 */
import type { Config } from './config.ts';
import { MY_FILTERS_LIST_ID } from './export-parts.ts';

export interface BackupSide {
  config: Config;
  localLists: readonly { id: string; text: string }[];
}

export type PreviewKind = 'change' | 'added' | 'removed' | 'conflict' | 'duplicate';

export interface PreviewItem {
  kind: PreviewKind;
  /** Settings area: Protection, Lists, My filters, Sites, Profiles, Reader, Other. */
  area: string;
  text: string;
}

export interface NoadImportPreview {
  exportedAt: number;
  app: string;
  /** Settings version the file was written with, when it is older than this NoAd's. */
  migratedFrom: number | null;
  items: PreviewItem[];
  counts: Record<PreviewKind, number>;
  myFilters: { added: number; removed: number; kept: number; duplicates: number };
}

const isRule = (l: string) => {
  const t = l.trim();
  return t !== '' && !t.startsWith('!') && !/^\[.*\]$/.test(t);
};

function rulesOf(side: BackupSide): string[] {
  const t = side.localLists.find((l) => l.id === MY_FILTERS_LIST_ID)?.text ?? '';
  return t
    .split(/\r?\n/)
    .filter(isRule)
    .map((l) => l.trim());
}

const stable = (x: unknown): string =>
  JSON.stringify(x, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)),
        )
      : v,
  );

const MAX_LISTED = 25;

export function compareBackups(
  current: BackupSide,
  incoming: BackupSide,
  meta: { exportedAt: number; app: string; migratedFrom: number | null },
): NoadImportPreview {
  const items: PreviewItem[] = [];
  const add = (kind: PreviewKind, area: string, text: string) => items.push({ kind, area, text });
  const a = current.config;
  const b = incoming.config;

  // Protection
  if (a.protection.enabled !== b.protection.enabled)
    add('change', 'Protection', `Protection: ${b.protection.enabled ? 'on' : 'off'}`);
  if (a.protection.mode !== b.protection.mode)
    add('change', 'Protection', `Mode: ${a.protection.mode} → ${b.protection.mode}`);
  if (stable(a.protection.allowlistOnly) !== stable(b.protection.allowlistOnly))
    add('change', 'Protection', 'Allowlist-only settings differ');
  if (a.protection.cnameUncloak !== b.protection.cnameUncloak)
    add('change', 'Protection', `CNAME uncloaking: ${b.protection.cnameUncloak ? 'on' : 'off'}`);
  setDiff(a.protection.pausedSites, b.protection.pausedSites, 'Paused sites', add);

  // Per-site settings: same host, other values = a conflict the import resolves with the file's.
  const sitesA = new Map((a.protection.sites ?? []).map((s) => [s.host, s]));
  const sitesB = new Map((b.protection.sites ?? []).map((s) => [s.host, s]));
  const listed = { added: 0, removed: 0, conflict: 0 };
  for (const [host, s] of sitesB) {
    const old = sitesA.get(host);
    if (!old) {
      if (listed.added++ < MAX_LISTED) add('added', 'Sites', `Site settings for ${host}`);
    } else if (stable(old) !== stable(s)) {
      if (listed.conflict++ < MAX_LISTED)
        add('conflict', 'Sites', `${host}: the file's site settings replace yours`);
    }
  }
  for (const host of sitesA.keys())
    if (!sitesB.has(host) && listed.removed++ < MAX_LISTED)
      add('removed', 'Sites', `Site settings for ${host}`);
  more(listed, 'Sites', add);

  // Lists
  setDiff(a.lists.disabled, b.lists.disabled, 'Turned-off lists', add);
  if (a.lists.autoUpdate !== b.lists.autoUpdate)
    add('change', 'Lists', `Automatic list updates: ${b.lists.autoUpdate ? 'on' : 'off'}`);
  const customA = a.lists.custom.filter((l) => l.id !== MY_FILTERS_LIST_ID);
  const customB = b.lists.custom.filter((l) => l.id !== MY_FILTERS_LIST_ID);
  const keyOf = (l: { url: string | null; title: string }) => l.url ?? `file:${l.title}`;
  const byKeyA = new Map(customA.map((l) => [keyOf(l), l]));
  const seenB = new Set<string>();
  for (const l of customB) {
    const k = keyOf(l);
    if (seenB.has(k)) add('duplicate', 'Lists', `${l.title} is in the file twice`);
    seenB.add(k);
    const old = byKeyA.get(k);
    if (!old) add('added', 'Lists', `Custom list ${l.title}${l.url ? ` (${l.url})` : ''}`);
    else if (old.enabled !== l.enabled || old.title !== l.title)
      add('conflict', 'Lists', `${l.title}: the file's title and on/off state replace yours`);
  }
  for (const l of customA) if (!seenB.has(keyOf(l))) add('removed', 'Lists', `Custom list ${l.title}`);

  // My filters
  const rulesA = new Set(rulesOf(current));
  const listB = rulesOf(incoming);
  const setB = new Set(listB);
  const myFilters = {
    added: [...setB].filter((r) => !rulesA.has(r)).length,
    removed: [...rulesA].filter((r) => !setB.has(r)).length,
    kept: [...setB].filter((r) => rulesA.has(r)).length,
    duplicates: listB.length - setB.size,
  };
  if (myFilters.added)
    add('added', 'My filters', `${myFilters.added} rule${myFilters.added === 1 ? '' : 's'}`);
  if (myFilters.removed)
    add(
      'removed',
      'My filters',
      `${myFilters.removed} rule${myFilters.removed === 1 ? '' : 's'} not in the file`,
    );
  if (myFilters.duplicates)
    add(
      'duplicate',
      'My filters',
      `${myFilters.duplicates} rule${myFilters.duplicates === 1 ? ' is' : 's are'} in the file more than once`,
    );

  // Profiles: same name, other setup = conflict.
  for (const kind of ['protection', 'site'] as const) {
    const label = kind === 'protection' ? 'Protection profile' : 'Site profile';
    const pa = new Map(a.profiles[kind].map((p) => [p.name, p]));
    const pb = b.profiles[kind];
    const namesB = new Set<string>();
    for (const p of pb) {
      if (namesB.has(p.name)) add('duplicate', 'Profiles', `${label} ${p.name} is in the file twice`);
      namesB.add(p.name);
      const old = pa.get(p.name);
      const body = (x: object) => stable({ ...x, id: undefined });
      if (!old) add('added', 'Profiles', `${label} ${p.name}`);
      else if (body(old) !== body(p))
        add('conflict', 'Profiles', `${label} ${p.name}: the file's version replaces yours`);
    }
    for (const name of pa.keys()) if (!namesB.has(name)) add('removed', 'Profiles', `${label} ${name}`);
  }

  // Everything else, by area.
  const other: [string, unknown, unknown][] = [
    ['Reader', a.reader, b.reader],
    ['Privacy', a.privacy, b.privacy],
    ['Notifications', a.notifications, b.notifications],
    ['Interface', a.ui, b.ui],
    ['Statistics', a.stats, b.stats],
    ['Recommendations', a.recommendations, b.recommendations],
  ];
  for (const [area, x, y] of other)
    if (stable(x) !== stable(y)) add('change', area, `${area} settings differ`);

  const counts: Record<PreviewKind, number> = { change: 0, added: 0, removed: 0, conflict: 0, duplicate: 0 };
  for (const i of items) counts[i.kind]++;
  // "and N more" lines stand for N items.
  for (const k of ['added', 'removed', 'conflict'] as const)
    if (listed[k] > MAX_LISTED) counts[k] += listed[k] - MAX_LISTED - 1;
  return { ...meta, items, counts, myFilters };
}

function setDiff(
  a: readonly string[],
  b: readonly string[],
  what: string,
  add: (kind: PreviewKind, area: string, text: string) => void,
): void {
  const area = what === 'Paused sites' ? 'Protection' : 'Lists';
  const sa = new Set(a);
  const sb = new Set(b);
  const plus = [...sb].filter((x) => !sa.has(x));
  const minus = [...sa].filter((x) => !sb.has(x));
  const fmt = (xs: string[]) =>
    xs.length > MAX_LISTED
      ? `${xs.slice(0, MAX_LISTED).join(', ')} and ${xs.length - MAX_LISTED} more`
      : xs.join(', ');
  if (plus.length) add('added', area, `${what}: ${fmt(plus)}`);
  if (minus.length) add('removed', area, `${what}: ${fmt(minus)}`);
}

function more(
  n: { added: number; removed: number; conflict: number },
  area: string,
  add: (kind: PreviewKind, area: string, text: string) => void,
): void {
  for (const k of ['added', 'removed', 'conflict'] as const)
    if (n[k] > MAX_LISTED) add(k, area, `and ${n[k] - MAX_LISTED} more`);
}
