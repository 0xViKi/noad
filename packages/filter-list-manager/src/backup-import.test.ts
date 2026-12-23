import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BackupImportError, normalizeHostname, parseBackup } from './backup-import.ts';

const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../../../tests/fixtures/backups/${name}`, import.meta.url)), 'utf8');

describe('uBlock Origin backup', () => {
  const plan = parseBackup(fixture('ublock-origin.json'));
  const item = (source: string) => plan.items.find((i) => i.source === source);

  it('maps uBO lists to the catalogue and picks the mode that covers them', () => {
    expect(plan.format).toBe('ublock-origin');
    expect(plan.sourceVersion).toBe('1.67.0');
    expect(plan.catalogLists).toEqual([
      'ubo-unbreak',
      'ubo-quick-fixes',
      'easylist',
      'ubo-filters',
      'easyprivacy',
      'ubo-privacy',
      'ubo-badware',
      'urlhaus',
      'fanboy-annoyance',
    ]);
    // Fanboy's Annoyance needs Strong; Strong's other lists the backup did not have are turned off.
    expect(plan.mode).toBe('strong');
    // Threat lists the backup did not have (phishing, NoCoin) stay on.
    expect(plan.turnOff).toEqual(['adguard-url-tracking', 'ubo-cookies', 'ubo-annoyances', 'hagezi-pro']);
    expect(item('fanboy-cookiemonster')?.status).toBe('approximated');
  });

  it('subscribes to known and custom lists by address, never over plain HTTP', () => {
    // URLhaus is a bundled list now, so it is not added again.
    expect(plan.customLists.map((l) => l.url)).toEqual([
      expect.stringContaining('pgl.yoyo.org'),
      'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts',
      'https://example.org/my-list.txt',
    ]);
    expect(item('urlhaus-1')?.status).not.toBe('unsupported');
    expect(item('http://insecure.example/list.txt')?.status).toBe('unsupported');
    expect(item('some-removed-list')?.status).toBe('unsupported');
  });

  it('imports My filters and the trusted sites it can express', () => {
    expect(plan.userRules).toMatchObject({ title: 'uBlock Origin – My filters', rules: 3 });
    expect(plan.pausedSites).toEqual(['bank.example', 'news.example', 'shop.example']);
    expect(item('*.shop.example')?.status).toBe('approximated');
    expect(item('https://forum.example/thread/12')?.status).toBe('unsupported');
    expect(item('/^https?:\\/\\/regex\\.example\\//')?.status).toBe('unsupported');
    // Defaults are not reported at all.
    expect(item('chrome-extension-scheme')).toBeUndefined();
  });

  it('reports dynamic filtering and per-site switches it cannot carry over', () => {
    const dyn = plan.items.find((i) => i.area === 'dynamic-filtering')!;
    expect(dyn.source).toBe('3 dynamic filtering rules');
    expect(dyn.detail).toContain('Aggressive');
    expect(plan.items.filter((i) => i.area === 'switches').map((i) => [i.source, i.detail])).toEqual([
      ['no-popups', expect.stringContaining('1 per-site setting;')],
      ['no-cosmetic-filtering', expect.stringContaining('2 per-site settings')],
    ]);
  });
});

describe('AdGuard backup', () => {
  const plan = parseBackup(fixture('adguard.json'));
  const item = (source: string) => plan.items.find((i) => i.source === source);

  it('maps AdGuard filters and subscribes to the rest by their published address', () => {
    expect(plan.format).toBe('adguard');
    expect(plan.catalogLists).toEqual(['easylist', 'easyprivacy', 'fanboy-annoyance']);
    expect(plan.mode).toBe('strong');
    expect(plan.customLists.map((l) => l.title)).toEqual([
      'AdGuard Base filter',
      'AdGuard Tracking Protection filter',
      'AdGuard Social Media filter',
      'My custom',
    ]);
    // #14 is deprecated (not in the registry), #999 unknown, #1000 is a custom filter's number.
    expect(item('Filter #14')?.status).toBe('unsupported');
    expect(item('Filter #999')?.status).toBe('unsupported');
    expect(item('Filter #1000')).toBeUndefined();
    expect(item('Off list')?.status).toBe('skipped');
  });

  it('keeps disabled user rules out and pauses allowlisted sites', () => {
    expect(plan.userRules?.text).not.toContain('keep.example');
    expect(plan.userRules?.rules).toBe(2);
    expect(plan.pausedSites).toEqual(['trusted.example', 'xn--bcher-kva.example']);
    expect(item('Search ads and self-promotion')?.status).toBe('unsupported');
  });

  it('imports nothing from an inverted allowlist', () => {
    const b = JSON.parse(fixture('adguard.json')) as { filters: { whitelist: { inverted: boolean } } };
    b.filters.whitelist.inverted = true;
    const p = parseBackup(JSON.stringify(b));
    expect(p.pausedSites).toEqual([]);
    expect(p.items.find((i) => i.source === 'Inverted allowlist')?.status).toBe('unsupported');
  });
});

describe('hostile backups', () => {
  it('rejects what is not a backup', () => {
    for (const text of ['', 'not json', '[]', '"x"', '{"a":1}', '<html>']) {
      expect(() => parseBackup(text), text).toThrow(BackupImportError);
    }
  });

  it('ignores fields of the wrong type and prototype keys', () => {
    const plan = parseBackup(
      JSON.stringify({
        selectedFilterLists: ['__proto__', 'constructor', 42, null, { x: 1 }, 'toString'],
        whitelist: 'not-an-array.example\n__proto__',
        userFilters: 12,
        dynamicFilteringString: ['x'],
      }),
    );
    expect(plan.catalogLists).toEqual([]);
    expect(plan.customLists).toEqual([]);
    expect(plan.userRules).toBeNull();
    expect(plan.pausedSites).toEqual(['not-an-array.example']);
    expect(plan.items.filter((i) => i.status === 'unsupported').map((i) => i.source)).toEqual([
      '__proto__',
      'constructor',
      'toString',
      '__proto__',
    ]);
  });

  it('accepts only real hostnames as paused sites', () => {
    expect(normalizeHostname('Example.COM')).toBe('example.com');
    for (const bad of [
      'localhost',
      'a b.example',
      'x.example/path',
      'user@x.example',
      'x.example:80',
      '',
      '..',
      '*',
    ]) {
      expect(normalizeHostname(bad), bad).toBeNull();
    }
  });
});
