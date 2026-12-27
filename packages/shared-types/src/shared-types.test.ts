import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import {
  LOG_CSV_COLUMNS,
  type LogEntry,
  csvCell,
  logEntriesToCsv,
  logEntriesToJson,
  ConfigPatchSchema,
  ConfigSchema,
  CustomListSchema,
  DIAGNOSTICS,
  RPC_METHODS,
  coversHost,
  defaultConfig,
  defaultSitePolicy,
  deniedSiteFor,
  hostnameFromInput,
  isDefaultSitePolicy,
  isRpcMethod,
} from './index.ts';

describe('config schema', () => {
  it('accepts the defaults', () => {
    expect(v.safeParse(ConfigSchema, defaultConfig()).success).toBe(true);
  });

  it('rejects unknown keys (strict objects)', () => {
    const bad = { ...defaultConfig(), extra: true };
    expect(v.safeParse(ConfigSchema, bad).success).toBe(false);
  });

  it('bounds Reader view preferences', () => {
    const bad = defaultConfig();
    bad.reader.defaults.fontSize = 80;
    expect(v.safeParse(ConfigSchema, bad).success).toBe(false);
    const site = defaultConfig();
    site.reader.sites.push({ host: 'Not A Host', auto: true });
    expect(v.safeParse(ConfigSchema, site).success).toBe(false);
  });

  it('rejects out-of-range retention', () => {
    const bad = defaultConfig();
    bad.stats.retentionDays = 0;
    expect(v.safeParse(ConfigSchema, bad).success).toBe(false);
  });

  it('patch schema rejects fields the UI may not change', () => {
    expect(v.safeParse(ConfigPatchSchema, { schemaVersion: 2 }).success).toBe(false);
    expect(v.safeParse(ConfigPatchSchema, { onboarding: { completedAt: 1 } }).success).toBe(false);
    expect(v.safeParse(ConfigPatchSchema, { ui: { theme: 'dark' } }).success).toBe(true);
  });
});

describe('custom list schema', () => {
  const ok = {
    id: 'custom-a1',
    title: 'Mine',
    url: 'https://lists.example/x.txt',
    enabled: true,
    addedAt: 1,
  };
  const valid = (patch: Record<string, unknown>) =>
    v.safeParse(CustomListSchema, { ...ok, ...patch }).success;
  it('accepts HTTPS, loopback HTTP and file imports', () => {
    expect(valid({})).toBe(true);
    expect(valid({ url: 'http://127.0.0.1:8080/list.txt' })).toBe(true);
    expect(valid({ url: 'http://localhost/list.txt' })).toBe(true);
    expect(valid({ url: null })).toBe(true);
  });
  it('rejects other URLs and ids', () => {
    expect(valid({ url: 'http://lists.example/x.txt' })).toBe(false);
    expect(valid({ url: 'https://user:pw@lists.example/x.txt' })).toBe(false);
    expect(valid({ url: 'data:text/plain,x' })).toBe(false);
    expect(valid({ url: 'https://a.example/ x' })).toBe(false);
    expect(valid({ id: 'easylist' })).toBe(false);
    expect(valid({ id: 'custom-../x' })).toBe(false);
    expect(valid({ title: '' })).toBe(false);
  });
});

describe('diagnostic registry', () => {
  it('uses well-formed codes', () => {
    for (const code of Object.keys(DIAGNOSTICS)) expect(code).toMatch(/^NOAD-[A-Z]\d{3}$/);
  });
});

describe('rpc contract', () => {
  it('exposes only page-scoped methods to content scripts', () => {
    // All read-only except page.report and page.recorders, which only record (in memory, bounded)
    // facts about the sender's own frame, and reader.savePrefs, which changes
    // Reader view preferences only (the site is the sender's top frame). The
    // zapper's and picker's methods need the session's secret token and the
    // top frame of the session's tab. popups.notice needs the notice's token
    // (top frame, same tab and site) and changes only that site's pop-ups or
    // turns the notice off. password.notice needs the warning's token (same frame
    // and page) and only remembers the site's name, goes back or closes the tab.
    // messages.notice needs the blocked-page notice's token (top frame, same tab and
    // site): it opens NoAd's popup, or that one blocked page in that tab.
    const csMethods = Object.entries(RPC_METHODS)
      .filter(([, m]) => (m.allowedFrom as readonly string[]).includes('content-script'))
      .map(([name]) => name);
    expect(csMethods).toEqual([
      'system.ping',
      'cosmetic.page',
      'page.report',
      'password.check',
      'password.used',
      'password.notice',
      'page.recorders',
      'cosmetic.generic',
      'reader.savePrefs',
      'reader.fonts',
      'picker.save',
      'zapper.zap',
      'zapper.undo',
      'picker.undo',
      'popups.notice',
      'messages.notice',
    ]);
  });

  it('does not treat prototype keys as methods', () => {
    expect(isRpcMethod('toString')).toBe(false);
    expect(isRpcMethod('__proto__')).toBe(false);
    expect(isRpcMethod('config.get')).toBe(true);
  });
});

describe('request log export', () => {
  const entry: LogEntry = {
    id: 1,
    rev: 4,
    time: Date.UTC(2026, 11, 16, 10, 0, 0, 5),
    tabId: 3,
    page: 'news.example',
    url: 'https://ads.example/a.js?x=1,2',
    type: 'script',
    method: 'GET',
    thirdParty: true,
    outcome: 'blocked',
    rule: { text: '||ads.example^$script', listId: 'easylist', line: 12, exception: false },
    attribution: 'observed',
    note: null,
  };
  it('writes CSV with quoting and no spreadsheet formulas', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('-1+1')).toBe(`"'-1+1"`);
    expect(csvCell('@SUM(A1)')).toBe(`"'@SUM(A1)"`);
    expect(csvCell(null)).toBe('');
    const csv = logEntriesToCsv([entry]).split('\r\n');
    expect(csv[0]).toBe(LOG_CSV_COLUMNS.join(','));
    expect(csv[1]).toBe(
      '2026-12-16T10:00:00.005Z,3,news.example,blocked,script,GET,"https://ads.example/a.js?x=1,2",true,||ads.example^$script,easylist,12,observed,',
    );
    expect(csv[2]).toBe('');
  });
  it('writes JSON with a format header and no internal fields', () => {
    const doc = JSON.parse(logEntriesToJson([entry], Date.UTC(2026, 11, 16))) as {
      format: string;
      requests: Record<string, unknown>[];
    };
    expect(doc.format).toBe('noad-request-log');
    expect(doc.requests[0]).not.toHaveProperty('rev');
    expect(doc.requests[0]).toMatchObject({ time: '2026-12-16T10:00:00.005Z', outcome: 'blocked' });
  });
});

describe('site helpers', () => {
  it('reads a site name from user input', () => {
    expect(hostnameFromInput(' https://www.Example.com/path ')).toBe('example.com');
    expect(hostnameFromInput('news.example.co.uk')).toBe('news.example.co.uk');
    expect(hostnameFromInput('localhost')).toBeNull();
    expect(hostnameFromInput('not a host')).toBeNull();
    expect(hostnameFromInput('')).toBeNull();
  });

  it('finds the denied site for a host', () => {
    const sites = [
      { ...defaultSitePolicy('bad.test'), deny: true },
      { ...defaultSitePolicy('ok.bad.test'), images: true },
    ];
    expect(deniedSiteFor(sites, 'x.bad.test')).toBe('bad.test');
    expect(deniedSiteFor(sites, 'ok.bad.test')).toBeNull();
    expect(isDefaultSitePolicy(defaultSitePolicy('a.test'))).toBe(true);
    expect(coversHost('a.test', 'b.a.test')).toBe(true);
    expect(coversHost('a.test', 'ba.test')).toBe(false);
  });
});

describe('session recorders', () => {
  it('finds recorder services among a page’s requests, not on the vendor’s own site', async () => {
    const { recordersIn, recorderOfHost } = await import('./recorders.ts');
    expect(recorderOfHost('static.hotjar.com')).toBe('hotjar');
    expect(recorderOfHost('www.clarity.ms')).toBe('clarity');
    expect(recorderOfHost('nothotjar.com')).toBeNull();
    expect(
      recordersIn('shop.example', [
        'https://static.hotjar.com/c/hotjar-1.js',
        'https://edge.fullstory.com/s/fs.js',
        'https://cdn.example/app.js',
        'not a url',
      ]),
    ).toEqual(['hotjar', 'fullstory']);
    expect(recordersIn('www.hotjar.com', ['https://static.hotjar.com/c.js'])).toEqual([]);
  });
});
