import { describe, expect, it } from 'vitest';
import { compareBackups } from './backup-compare.ts';
import { type Config, defaultConfig } from './config.ts';
import { EXPORT_FORMATS, EXPORT_PARTS, exportPart, fullBackup, MY_FILTERS_LIST_ID } from './export-parts.ts';
import { parseNoadBackup } from './noad-backup.ts';

const meta = { exportedAt: 1, app: '0.1.0', migratedFrom: null };
const myFilters = (text: string) => [{ id: MY_FILTERS_LIST_ID, text }];

function config(change: (c: Config) => void): Config {
  const c = defaultConfig();
  change(c);
  return c;
}

describe('NoAd backup import preview', () => {
  it('reports nothing for the same settings', () => {
    const side = { config: defaultConfig(), localLists: myFilters('||a.example^\n') };
    const p = compareBackups(side, structuredClone(side), meta);
    expect(p.items).toEqual([]);
    expect(p.myFilters).toEqual({ added: 0, removed: 0, kept: 1, duplicates: 0 });
  });

  it('changes, additions, removals, conflicts and duplicates', () => {
    const now = {
      config: config((c) => {
        c.protection.pausedSites = ['keep.example', 'gone.example'];
        c.protection.sites = [
          { host: 'same.example', deny: true },
          { host: 'diff.example', deny: false, scripts: false },
          { host: 'only-mine.example', deny: true },
        ] as Config['protection']['sites'];
        c.lists.custom = [
          { id: 'custom-a', title: 'A', url: 'https://a.example/list.txt', enabled: true, addedAt: 1 },
          { id: 'custom-b', title: 'B', url: 'https://b.example/list.txt', enabled: true, addedAt: 1 },
        ];
      }),
      localLists: myFilters('! mine\n||old.example^\n||both.example^\n'),
    };
    const file = {
      config: config((c) => {
        c.protection.mode = 'strong';
        c.protection.pausedSites = ['keep.example', 'new.example'];
        c.protection.sites = [
          { host: 'same.example', deny: true },
          { host: 'diff.example', deny: true },
          { host: 'only-file.example', deny: true },
        ] as Config['protection']['sites'];
        c.lists.custom = [
          { id: 'custom-x', title: 'A', url: 'https://a.example/list.txt', enabled: false, addedAt: 2 },
          { id: 'custom-y', title: 'C', url: 'https://c.example/list.txt', enabled: true, addedAt: 2 },
        ];
        c.reader.defaults.fontSize = 22;
      }),
      localLists: myFilters('||both.example^\n||new.example^\n||new.example^\n'),
    };
    const p = compareBackups(now, file, meta);
    const texts = (kind: string) => p.items.filter((i) => i.kind === kind).map((i) => `${i.area}: ${i.text}`);
    expect(texts('change')).toEqual(['Protection: Mode: medium → strong', 'Reader: Reader settings differ']);
    expect(texts('conflict')).toEqual([
      "Sites: diff.example: the file's site settings replace yours",
      "Lists: A: the file's title and on/off state replace yours",
    ]);
    expect(texts('added')).toEqual([
      'Protection: Paused sites: new.example',
      'Sites: Site settings for only-file.example',
      'Lists: Custom list C (https://c.example/list.txt)',
      'My filters: 1 rule',
    ]);
    expect(texts('removed')).toEqual([
      'Protection: Paused sites: gone.example',
      'Sites: Site settings for only-mine.example',
      'Lists: Custom list B',
      'My filters: 1 rule not in the file',
    ]);
    expect(texts('duplicate')).toEqual(['My filters: 1 rule is in the file more than once']);
    expect(p.myFilters).toEqual({ added: 1, removed: 1, kept: 1, duplicates: 1 });
    expect(p.counts).toEqual({ change: 2, added: 4, removed: 4, conflict: 2, duplicate: 1 });
  });
});

describe('export round trips', () => {
  const src = {
    config: config((c) => {
      c.protection.pausedSites = ['paused.example'];
      c.protection.sites = [{ host: 'deny.example', deny: true }] as Config['protection']['sites'];
    }),
    localLists: myFilters('! Title: My filters\n||a.example^\nexample.com##.ad\n'),
    app: '0.1.0',
    exportedAt: Date.UTC(2026, 0, 2),
  };

  it('everything → parse → compare: no differences', () => {
    const file = exportPart(src, 'everything', 'json');
    const back = parseNoadBackup(JSON.parse(file.text));
    expect(back).not.toBeNull();
    expect(back).toEqual(fullBackup(src));
    const p = compareBackups(src, { config: back!.config as Config, localLists: back!.localLists }, meta);
    expect(p.items).toEqual([]);
  });

  it('every part and format writes a file', () => {
    for (const part of EXPORT_PARTS) {
      for (const format of EXPORT_FORMATS[part]) {
        const f = exportPart(src, part, format);
        expect(f.text.length).toBeGreaterThan(0);
        if (format === 'json') expect(() => JSON.parse(f.text) as unknown).not.toThrow();
      }
    }
    expect(exportPart(src, 'allowlist', 'text').text).toContain('\npaused.example\n');
    expect(exportPart(src, 'denylist', 'text').text).toContain('\ndeny.example\n');
    expect(exportPart(src, 'rules', 'text').text).toContain('||a.example^\nexample.com##.ad\n');
    expect(() => exportPart(src, 'profiles', 'text')).toThrow('JSON only');
  });
});
