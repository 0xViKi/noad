import { domainToASCII } from 'node:url';
import { describe, expect, it } from 'vitest';
import { analyzeLogin } from './login.ts';

const codes = (pageUrl: string, action: string | null, hasPassword = true) =>
  analyzeLogin({ pageUrl, forms: [{ action, hasPassword }] }).map((f) => `${f.code}:${f.confidence}`);

describe('analyzeLogin', () => {
  it('ignores pages without a password field', () => {
    expect(codes('http://paypa1.com/', 'http://evil.test/', false)).toEqual([]);
  });

  it('flags a password page over HTTP, except on localhost', () => {
    expect(codes('http://shop.example/login', null)).toEqual(['password-over-http:high']);
    expect(codes('http://localhost:8080/login', null)).toEqual([]);
  });

  it('flags a form that posts over HTTP from an HTTPS page', () => {
    expect(codes('https://shop.example/', 'http://shop.example/session')).toEqual([
      'password-http-action:high',
    ]);
  });

  it('notes a cross-site form action at low confidence on an ordinary site', () => {
    expect(codes('https://shop.example/', 'https://auth.other.example/post')).toEqual([
      'password-cross-origin-action:low',
    ]);
    expect(codes('https://shop.example/', 'https://id.shop.example/post')).toEqual([]);
  });

  it('flags a password page on a lookalike host at high confidence', () => {
    expect(codes(`https://${domainToASCII('pаypal.com')}/signin`, 'https://collector.example/x')).toEqual([
      'password-cross-origin-action:high',
      'password-on-lookalike:high',
    ]);
  });

  it('raises a typo name to medium when it asks for a password', () => {
    expect(codes('https://gooogle.com/', null)).toEqual(['password-on-lookalike:medium']);
    expect(codes('https://booking-verify.com/', null)).toEqual(['password-on-lookalike:medium']);
  });

  it('flags a password page on a bare IP address', () => {
    expect(codes('https://203.0.113.7/login', null)).toEqual(['password-on-ip:medium']);
  });

  it('ignores non-web pages and bad URLs', () => {
    expect(codes('file:///tmp/a.html', null)).toEqual([]);
    expect(codes('not a url', null)).toEqual([]);
    expect(codes('https://shop.example/', 'data:text/plain,x')).toEqual([]);
  });
});
