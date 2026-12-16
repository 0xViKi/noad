import { describe, expect, it } from 'vitest';
import { analyzeDownload, type DownloadFacts } from './downloads.ts';

const codes = (f: DownloadFacts) => analyzeDownload(f).map((x) => `${x.code}:${x.confidence}`);
const https = 'https://files.example/get';

describe('analyzeDownload', () => {
  it('gives nothing for an ordinary document', () => {
    expect(codes({ url: https, filename: 'report.pdf', mime: 'application/pdf' })).toEqual([]);
  });

  it('notes a program at low confidence', () => {
    expect(codes({ url: https, filename: 'setup.exe', mime: 'application/octet-stream' })).toEqual([
      'download-dangerous-type:low',
    ]);
  });

  it('flags a double extension', () => {
    expect(codes({ url: https, filename: 'invoice.pdf.exe' })).toEqual([
      'download-double-extension:high',
      'download-dangerous-type:low',
    ]);
  });

  it('flags hidden text-direction characters', () => {
    expect(codes({ url: https, filename: 'photo\u202egnp.scr' })[0]).toBe('download-bidi-name:high');
  });

  it('flags padded names', () => {
    expect(codes({ url: https, filename: 'document          .exe' })).toContain(
      'download-padded-name:medium',
    );
  });

  it('flags MIME mismatches in both directions', () => {
    expect(codes({ url: https, filename: 'cat.scr', mime: 'image/jpeg' })).toContain(
      'download-mime-mismatch:medium',
    );
    expect(codes({ url: https, filename: 'cat.jpg', mime: 'application/x-msdownload' })).toEqual([
      'download-mime-mismatch:medium',
    ]);
  });

  it('flags macro documents at low confidence', () => {
    expect(codes({ url: https, filename: 'Q3.xlsm' })).toEqual(['download-macro-document:low']);
  });

  it('flags programs over HTTP and hosts on a threat list', () => {
    expect(codes({ url: 'http://files.example/a.msi', filename: 'a.msi' })).toContain(
      'download-over-http:medium',
    );
    expect(codes({ url: 'http://files.example/a.txt', filename: 'a.txt' })).toEqual([]);
    expect(codes({ url: https, filename: 'a.zip', threatListed: true })).toEqual([
      'download-threat-host:high',
    ]);
  });

  it('uses only the base name and ignores a bad URL', () => {
    expect(codes({ url: 'nope', filename: 'C:\\dl\\x.pdf.exe' })[0]).toBe('download-double-extension:high');
  });
});
