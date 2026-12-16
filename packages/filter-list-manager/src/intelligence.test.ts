import { describe, expect, it } from 'vitest';
import { type ListContext, analyzeLists, profileList } from './intelligence.ts';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-16T00:00:00Z');

const hosts = (prefix: string, n: number, from = 0) =>
  Array.from({ length: n }, (_, i) => `||${prefix}${i + from}.example^`).join('\n');

function ctx(id: string, extra: Partial<ListContext> = {}): ListContext {
  return {
    id,
    title: id.toUpperCase(),
    url: `https://l.example/${id}.txt`,
    source: 'download',
    fetchedAt: NOW - DAY,
    expiresMs: null,
    curated: false,
    ...extra,
  };
}

describe('profileList', () => {
  it('treats differently spelled forms of one rule as the same rule', () => {
    const p = profileList(
      'a',
      [
        '||ads.example^$script,third-party',
        '||ads.example^$third-party,script',
        '||ADS.example^$THIRD-PARTY,SCRIPT',
        'example.com,example.org##.ad',
        'example.org,example.com##.ad',
        '||other.example^',
      ].join('\n'),
    );
    expect(p.network + p.cosmetic).toBe(6);
    expect(p.keys.length).toBe(3);
    expect(p.duplicatesWithin).toBe(3);
  });

  it('reads the update interval and counts broad exceptions', () => {
    const p = profileList(
      'a',
      '! Expires: 2 days\n@@*$document\n@@||com^\n@@|http\n@@||safe.example^$domain=x.com\n',
    );
    expect(p.expiresMs).toBe(2 * DAY);
    expect(p.exceptions).toBe(4);
    expect(p.broadExceptions).toBe(3);
  });
});

describe('analyzeLists', () => {
  it('reports contribution, overlap and near-duplicate lists', () => {
    const a = profileList('a', hosts('x', 1000));
    const b = profileList('b', `${hosts('x', 1000)}\n${hosts('y', 20)}`); // a copy of a, plus a little
    const c = profileList('c', `${hosts('x', 180)}\n${hosts('z', 20)}`); // mostly inside a
    const d = profileList('d', hosts('w', 500)); // unrelated
    const r = analyzeLists([d, c, a, b], [ctx('a'), ctx('b'), ctx('c'), ctx('d')], NOW);
    expect(r.totalUnique).toBe(1000 + 20 + 20 + 500);
    expect(r.lists.map((l) => l.id)).toEqual(['b', 'a', 'd', 'c']); // largest first
    const insight = Object.fromEntries(r.lists.map((l) => [l.id, l]));
    expect(insight['d']).toMatchObject({ unique: 500, sharedWithOthers: 0 });
    expect(insight['b']).toMatchObject({ unique: 20, sharedWithOthers: 1000 });
    expect(insight['c']).toMatchObject({ unique: 20, sharedWithOthers: 180 });
    expect(r.overlaps.map((o) => [o.a, o.b].sort().join('+'))).toEqual(['a+b', 'a+c', 'b+c']);
    const codes = r.warnings.map((w) => `${w.code}:${[...w.listIds].sort().join('+')}`);
    expect(codes).toContain('duplicate-list:a+b');
    expect(codes).toContain('overlap:a+c'); // 90% of c is already in a
    expect(r.warnings.some((w) => w.listIds.includes('d'))).toBe(false);
  });

  it('flags stale, invalid, insecure and exception-heavy lists, but not curated unbreak lists', () => {
    const unbreak = `${'@@||site.example^$script\n'.repeat(1)}${Array.from({ length: 40 }, (_, i) => `@@||s${i}.example^`).join('\n')}\n||ad.example^\n`;
    const broad = '@@*$document\n@@||com^\n@@|http\n||ad.example^\n';
    const junk = `${hosts('j', 100)}\n${'||a^$unknownoption\n'.repeat(60)}`;
    const profiles = [
      profileList('unbreak', unbreak),
      profileList('broad', broad),
      profileList('junk', junk),
      profileList('old', hosts('o', 10)),
      profileList('local', hosts('l', 10)),
    ];
    const r = analyzeLists(
      profiles,
      [
        ctx('unbreak', { curated: true }),
        ctx('broad'),
        ctx('junk'),
        ctx('old', { fetchedAt: NOW - 20 * DAY, expiresMs: 4 * DAY }),
        ctx('local', { url: 'http://127.0.0.1:8080/l.txt' }),
      ],
      NOW,
    );
    const by = (code: string) =>
      r.warnings.filter((w) => w.code === code).map((w) => `${w.severity}:${w.listIds.join('+')}`);
    expect(by('suspicious-source')).toEqual(['warning:broad', 'info:local']);
    expect(by('invalid-rules')).toEqual(['info:junk']);
    expect(by('stale')).toEqual(['warning:old']);
  });

  it('does not call a fresh or slowly updated list stale, and notes old file imports', () => {
    const p = [profileList('weekly', hosts('a', 5)), profileList('file', hosts('b', 5))];
    const r = analyzeLists(
      p,
      [
        ctx('weekly', { fetchedAt: NOW - 10 * DAY, expiresMs: 7 * DAY }),
        ctx('file', { url: null, source: 'file', fetchedAt: NOW - 40 * DAY }),
      ],
      NOW,
    );
    expect(r.warnings.map((w) => `${w.code}:${w.severity}:${w.listIds[0]}`)).toEqual(['stale:info:file']);
  });
});
