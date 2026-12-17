/**
 * Export variants (Dashboard → Import/Export, `noad export`): everything, or
 * one part (lists, rules, allowlist, denylist, profiles) as JSON or text.
 * Pure: the extension and the CLI make the same files.
 */
import type { Config } from './config.ts';
import { NOAD_BACKUP_FORMAT, NOAD_BACKUP_VERSION, type NoadBackup } from './noad-backup.ts';
import { profilesToJson } from './profiles.ts';

export const EXPORT_PARTS = ['everything', 'lists', 'rules', 'allowlist', 'denylist', 'profiles'] as const;
export type ExportPart = (typeof EXPORT_PARTS)[number];
export type ExportFormat = 'json' | 'text';

/** Formats each part can be written in. */
export const EXPORT_FORMATS: Readonly<Record<ExportPart, readonly ExportFormat[]>> = {
  everything: ['json'],
  lists: ['json', 'text'],
  rules: ['text', 'json'],
  allowlist: ['text', 'json'],
  denylist: ['text', 'json'],
  profiles: ['json'],
};

export const EXPORT_PART_LABEL: Readonly<Record<ExportPart, string>> = {
  everything: 'Everything (full backup)',
  lists: 'Filter lists',
  rules: 'My filters',
  allowlist: 'Allowlist (paused sites)',
  denylist: 'Denylist (blocked sites)',
  profiles: 'Profiles',
};

/** Custom list that holds the user's own rules. */
export const MY_FILTERS_LIST_ID = 'custom-myfilters';

/** Rule layer of a list: "My filters" are the user's rules (tiers 3–4), every other list a subscription. */
export function listLayer(listId: string): 'user' | 'subscription' {
  return listId === MY_FILTERS_LIST_ID ? 'user' : 'subscription';
}

export interface ExportSource {
  config: Config;
  /** Text of lists that cannot be downloaded again (My filters, imported files). */
  localLists: readonly { id: string; text: string }[];
  app: string;
  exportedAt: number;
}

export interface ExportFile {
  filename: string;
  mime: 'application/json' | 'text/plain';
  text: string;
}

export const PART_FORMAT_PREFIX = 'noad-';

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function json(part: ExportPart, at: number, body: Record<string, unknown>): ExportFile {
  return {
    filename: `noad-${part}-${day(at)}.json`,
    mime: 'application/json',
    text: `${JSON.stringify({ format: `${PART_FORMAT_PREFIX}${part}`, version: 1, exportedAt: at, ...body }, null, 2)}\n`,
  };
}

function text(part: ExportPart, at: number, header: string, lines: readonly string[]): ExportFile {
  return {
    filename: `noad-${part}-${day(at)}.txt`,
    mime: 'text/plain',
    text: `! ${header}\n! Exported by NoAd on ${day(at)}\n${lines.join('\n')}${lines.length ? '\n' : ''}`,
  };
}

/** The full backup object (what "Everything" writes). */
export function fullBackup(src: ExportSource): NoadBackup {
  return {
    format: NOAD_BACKUP_FORMAT,
    version: NOAD_BACKUP_VERSION,
    exportedAt: src.exportedAt,
    app: src.app,
    config: structuredClone(src.config),
    localLists: src.localLists.map((l) => ({ id: l.id, text: l.text })),
  };
}

/** One export file. Throws for a format the part does not have. */
export function exportPart(src: ExportSource, part: ExportPart, format: ExportFormat): ExportFile {
  if (!EXPORT_FORMATS[part].includes(format)) {
    throw new Error(
      `${EXPORT_PART_LABEL[part]} can be exported as ${EXPORT_FORMATS[part].map((f) => f.toUpperCase()).join(' or ')} only.`,
    );
  }
  const { config: c, exportedAt: at } = src;
  switch (part) {
    case 'everything':
      return {
        filename: `noad-backup-${day(at)}.json`,
        mime: 'application/json',
        text: `${JSON.stringify(fullBackup(src), null, 2)}\n`,
      };
    case 'lists': {
      const custom = c.lists.custom.filter((l) => l.id !== MY_FILTERS_LIST_ID);
      if (format === 'text') {
        // One address per line: the form uBlock Origin and AdGuard import.
        return text(
          part,
          at,
          'NoAd filter list subscriptions (addresses)',
          custom.filter((l) => l.url !== null && l.enabled).map((l) => l.url!),
        );
      }
      return json(part, at, {
        mode: c.protection.mode,
        disabled: [...c.lists.disabled],
        custom: custom.map((l) => ({ title: l.title, url: l.url, enabled: l.enabled })),
      });
    }
    case 'rules': {
      const t = src.localLists.find((l) => l.id === MY_FILTERS_LIST_ID)?.text ?? '';
      const rules = t.split(/\r?\n/).filter((l) => l.trim() !== '');
      if (format === 'text')
        return text(
          part,
          at,
          'NoAd: My filters',
          rules.filter((l) => !/^! (NoAd|Exported)/.test(l)),
        );
      return json(part, at, { rules });
    }
    case 'allowlist': {
      const sites = [...c.protection.pausedSites].sort();
      if (format === 'text') return text(part, at, 'NoAd allowlist: sites where NoAd is paused', sites);
      return json(part, at, { sites, pauseUntil: { ...(c.protection.pauseUntil ?? {}) } });
    }
    case 'denylist': {
      const sites = (c.protection.sites ?? [])
        .filter((s) => s.deny)
        .map((s) => s.host)
        .sort();
      if (format === 'text') return text(part, at, 'NoAd denylist: sites NoAd blocks', sites);
      return json(part, at, { sites });
    }
    case 'profiles':
      return {
        filename: `noad-profiles-${day(at)}.json`,
        mime: 'application/json',
        text: profilesToJson(c, new Date(at)),
      };
  }
}
