/**
 * False-positive corpus. Every hostname in `test-data/legit-domains.txt` is a real, legitimate
 * site (global and regional sites, brand-owned hosts, names close to brands, and IDNs).
 * Exit criterion: no medium or high finding on any of them, and few low findings.
 */
import { readFileSync } from 'node:fs';
import { domainToASCII } from 'node:url';
import { describe, expect, it } from 'vitest';
import { analyzeDownload } from './downloads.ts';
import { analyzeHostname } from './hostname.ts';
import { analyzeLogin } from './login.ts';
import { analyzeRedirects } from './redirects.ts';

const HOSTS = readFileSync(new URL('../test-data/legit-domains.txt', import.meta.url), 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l !== '' && !l.startsWith('#'));

describe('false-positive corpus', () => {
  it('has at least 500 hostnames, IDNs included', () => {
    expect(HOSTS.length).toBeGreaterThanOrEqual(500);
    expect(HOSTS.filter((h) => /[^ -~]/.test(h)).length).toBeGreaterThanOrEqual(40);
  });

  it('gives no medium or high hostname finding', () => {
    const bad = HOSTS.flatMap((h) =>
      analyzeHostname(domainToASCII(h))
        .findings.filter((f) => f.confidence !== 'low')
        .map((f) => `${h}: ${f.code} (${f.confidence})`),
    );
    expect(bad).toEqual([]);
  });

  it('gives a low finding on at most 2% of hosts', () => {
    const flagged = HOSTS.filter((h) => analyzeHostname(domainToASCII(h)).findings.length > 0);
    expect(flagged.length / HOSTS.length).toBeLessThanOrEqual(0.02);
  });

  it('gives no medium or high finding for an HTTPS same-site login form', () => {
    const bad = HOSTS.flatMap((h) => {
      const ascii = domainToASCII(h);
      const facts = {
        pageUrl: `https://${ascii}/login`,
        forms: [{ action: `https://${ascii}/session`, hasPassword: true }],
      };
      return analyzeLogin(facts)
        .filter((f) => f.confidence !== 'low')
        .map((f) => `${h}: ${f.code}`);
    });
    expect(bad).toEqual([]);
  });

  it('gives no medium or high finding for ordinary redirect chains', () => {
    const chains = [
      ['http://example.com/', 'https://example.com/'],
      ['https://t.co/abc', 'https://www.nytimes.com/2026/01/01/story.html'],
      ['https://accounts.google.com/o/oauth2/auth', 'https://github.com/login/oauth/callback'],
      ['https://bit.ly/x', 'https://www.youtube.com/watch?v=1'],
      ['https://example.org/', 'https://www.example.org/', 'https://www.example.org/en/'],
      ['https://lnkd.in/abc', 'https://www.linkedin.com/posts/1'],
    ];
    for (const c of chains)
      expect(analyzeRedirects(c).findings.filter((f) => f.confidence !== 'low')).toEqual([]);
  });

  it('gives no medium or high finding for ordinary downloads', () => {
    const files = [
      {
        url: 'https://download.mozilla.org/?product=firefox',
        filename: 'Firefox Setup 130.0.exe',
        mime: 'application/x-msdownload',
      },
      {
        url: 'https://nodejs.org/dist/v22.1.0/node-v22.1.0-x64.msi',
        filename: 'node-v22.1.0-x64.msi',
        mime: 'application/x-msi',
      },
      { url: 'https://example.com/report.pdf', filename: 'Annual report 2025.pdf', mime: 'application/pdf' },
      { url: 'https://example.com/photo', filename: 'IMG_2041.JPG', mime: 'image/jpeg' },
      { url: 'https://example.com/a.tar.gz', filename: 'linux-6.9.tar.gz', mime: 'application/gzip' },
      { url: 'https://code.jquery.com/jquery.min.js', filename: 'jquery.min.js', mime: 'text/javascript' },
      { url: 'https://example.com/file.zip', filename: 'my.project.v2.zip', mime: 'application/zip' },
      {
        url: 'https://example.com/plan.xlsx',
        filename: 'Budget plan.xlsx',
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      },
      {
        url: 'https://dl.google.com/chrome.dmg',
        filename: 'googlechrome.dmg',
        mime: 'application/x-apple-diskimage',
      },
    ];
    for (const f of files)
      expect(
        analyzeDownload(f).filter((x) => x.confidence !== 'low'),
        f.filename,
      ).toEqual([]);
  });
});
