/**
 * NoAd's own lists (`filters/`): every file passes the lint, the extension's
 * bundled copies match the files, and the helpers read and add entries.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { defaultPreprocessorEnv, parseList } from '../../rule-parser/src/index.ts';
import { blockCategory, catalogEntry, hasRedirectRuleset, listsForMode } from './index.ts';
import {
  NOAD_LISTS,
  NOAD_LIST_KINDS,
  addNoAdEntry,
  lintNoAdList,
  noAdListHeader,
  parseNoAdList,
} from './noad-lists.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const file = (name: string) => readFileSync(`${root}filters/${name}`, 'utf8');

describe('filters/ (NoAd lists)', () => {
  it.each(NOAD_LIST_KINDS)('%s: passes the lint, and the bundled copy matches', (kind) => {
    const info = NOAD_LISTS[kind];
    const text = file(info.file);
    expect(lintNoAdList(kind, text)).toEqual([]);
    // Run `node scripts/update-lists.ts <id>` (or `noad extras add`) after a change.
    expect(readFileSync(`${root}apps/extension/lists/${info.id}.txt`, 'utf8')).toBe(
      `${text.replace(/\s+$/, '')}\n`,
    );
    // Every rule is one the engine can use.
    const parsed = parseList(text, {
      listId: info.id,
      layer: 'subscription',
      env: defaultPreprocessorEnv('chromium', 'dnr'),
      maxDiagnostics: 10,
    });
    expect(parsed.stats.dropped).toBe(0);
  });

  it('are catalogue lists in every mode, with no redirect ruleset', () => {
    for (const kind of NOAD_LIST_KINDS) {
      const { id } = NOAD_LISTS[kind];
      expect(catalogEntry(id)?.url).toBe(
        `https://raw.githubusercontent.com/0xViKi/noad/main/filters/${id}.txt`,
      );
      expect(listsForMode('light').map((e) => e.id)).toContain(id);
      expect(hasRedirectRuleset(id)).toBe(false);
    }
    expect(blockCategory('noad-ads')).toBe('ads');
    expect(blockCategory('noad-privacy')).toBe('trackers');
    expect(blockCategory('noad-malware')).toBe('threats');
    expect(blockCategory('noad-miners')).toBe('threats');
  });

  it('noad-ads has clickadu.tech (moved from the built-in list)', () => {
    const { entries } = parseNoAdList(file('noad-ads.txt'));
    expect(entries.map((e) => e.domain)).toContain('clickadu.tech');
    const e = entries.find((x) => x.domain === 'clickadu.tech')!;
    expect(e.rules).toEqual(['||clickadu.tech^', '||clickadu.tech^$popup']);
    expect(e.seen).toBe('2026-12');
  });
});

describe('NoAd list helpers', () => {
  const empty = `${noAdListHeader('malware', '2026.12.24.1')}\n\n! (empty: add entries here)\n`;
  const now = new Date(Date.UTC(2026, 11, 24));

  it('adds an entry at the top, raises the version, and stays valid', () => {
    const one = addNoAdEntry(
      'malware',
      empty,
      { domain: 'Fake-Update.example', why: 'Fake update page.' },
      now,
    );
    expect(one).not.toContain('(empty');
    expect(one).toContain('! Version: 2026.12.24.2');
    expect(lintNoAdList('malware', one)).toEqual([]);
    const two = addNoAdEntry('malware', one, { domain: 'scam.example', why: 'Fake shop.' }, now);
    const { entries, header } = parseNoAdList(two);
    expect(header.version).toBe('2026.12.24.3');
    expect(entries.map((e) => e.domain)).toEqual(['scam.example', 'fake-update.example']);
    expect(entries[0]!.rules).toEqual(['||scam.example^$all']);
    expect(entries[0]!.why).toBe('scam.example · Fake shop. Seen 2026-12-24.');
    // A new day starts the counter again.
    const next = addNoAdEntry(
      'malware',
      two,
      { domain: 'c.example', why: 'x' },
      new Date(Date.UTC(2027, 0, 2)),
    );
    expect(parseNoAdList(next).header.version).toBe('2027.1.2.1');
  });

  it('refuses a bad domain, a listed one, or no reason', () => {
    const one = addNoAdEntry(
      'ads',
      empty.replace('malware and scams', 'ad domains'),
      { domain: 'a.example', why: 'x' },
      now,
    );
    expect(() => addNoAdEntry('ads', one, { domain: 'a.example', why: 'x' }, now)).toThrow('already');
    expect(() => addNoAdEntry('ads', one, { domain: 'not a domain', why: 'x' }, now)).toThrow('not a domain');
    expect(() => addNoAdEntry('ads', one, { domain: '*.example', why: 'x' }, now)).toThrow('not a domain');
    expect(() => addNoAdEntry('ads', one, { domain: 'b.example', why: '  ' }, now)).toThrow('why');
  });

  it('the lint finds missing reasons, foreign rules, duplicates and a wrong header', () => {
    const header = noAdListHeader('ads', '2026.12.24.1');
    expect(lintNoAdList('ads', `${header}\n\n||a.example^\n`)).toEqual([
      'line 9: the entry has no "! why" line above its rules.',
    ]);
    expect(lintNoAdList('ads', `${header}\n\n! why\n||a.example^\n||b.example^\n`)).toEqual([
      'line 9: "||b.example^" is not a rule for a.example.',
    ]);
    expect(lintNoAdList('ads', `${header}\n\n! one\n||a.example^\n\n! two\n||a.example^$popup\n`)).toEqual([
      'line 12: a.example is listed twice.',
    ]);
    expect(lintNoAdList('ads', `${header}\n\n! why\n||a.example^$redirect=noop.js\n`)).toEqual([
      'line 9: "||a.example^$redirect=noop.js" uses a redirect; NoAd lists only block.',
    ]);
    expect(lintNoAdList('privacy', header)).toContain(
      'Title must be "NoAd – trackers" (found NoAd – ad domains).',
    );
  });
});
