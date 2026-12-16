import { domainToASCII } from 'node:url';
import { CONFIDENCE_RANK, type Confidence, type FindingCode } from '@noad/shared-types';
import { describe, expect, it } from 'vitest';
import { allConfusable, skeleton } from './confusables.ts';
import { analyzeHostname, editDistance } from './hostname.ts';
import { decodePunycode, hostnameToUnicode } from './punycode.ts';
import { isSuspiciousMix, labelScripts } from './scripts.ts';

describe('punycode', () => {
  it('decodes RFC 3492 sample strings and IDN labels', () => {
    expect(decodePunycode('mller-kva')).toBe('müller');
    expect(decodePunycode('fiqs8s')).toBe('中国');
    expect(decodePunycode('e1afmkfd')).toBe('пример');
    expect(decodePunycode('egbpdaj6bu4bxfgehfvwxn')).toBe('ليهمابتكلموشعربي؟');
    expect(decodePunycode('ihqwcrb4cv8a8dqg056pqjye')).toBe('他们为什么不说中文');
  });

  it('agrees with the URL standard on round trips', () => {
    for (const u of ['müller.de', 'россия.рф', '日本語.jp', 'ελλάδα.ελ', 'straße.de', 'pаypal.com']) {
      expect(hostnameToUnicode(domainToASCII(u))).toBe(u.normalize('NFC'));
    }
  });

  it('rejects bad input and keeps the label', () => {
    expect(decodePunycode('99999999999')).toBeNull();
    expect(decodePunycode('ab-ç')).toBeNull();
    expect(hostnameToUnicode('xn--99999999999.com')).toBe('xn--99999999999.com');
  });
});

describe('skeleton and scripts', () => {
  it('maps look-alike letters to Latin', () => {
    expect(skeleton('pаypаl')).toBe('paypal'); // Cyrillic а
    expect(skeleton('аррӏе')).toBe('apple');
    expect(skeleton('paypa1')).toBe('paypal');
    expect(skeleton('rnicrosoft')).toBe('microsoft');
    expect(skeleton('gооglе')).toBe('google');
    expect(skeleton('pàypal')).toBe('paypal');
  });

  it('finds whole-script confusables but not ordinary Cyrillic words', () => {
    expect(allConfusable('аррӏе')).toBe(true);
    expect(allConfusable('москва')).toBe(false);
    expect(allConfusable('пример')).toBe(false);
    expect(allConfusable('abc')).toBe(false);
  });

  it('flags Latin + Cyrillic but allows Japanese mixing', () => {
    expect(isSuspiciousMix(labelScripts('pаypal'))).toBe(true);
    expect(isSuspiciousMix(labelScripts('ドメインname'))).toBe(false);
    expect(isSuspiciousMix(labelScripts('東京tokyo'))).toBe(false);
    expect(isSuspiciousMix(labelScripts('müller'))).toBe(false);
    expect(isSuspiciousMix(labelScripts('ελλάδα'))).toBe(false);
  });

  it('measures edit distance with swaps', () => {
    expect(editDistance('paypal', 'paypal')).toBe(0);
    expect(editDistance('paypal', 'paypall')).toBe(1);
    expect(editDistance('paypal', 'papyal')).toBe(1);
    expect(editDistance('google', 'goggle')).toBe(1);
    expect(editDistance('amazon', 'netflix')).toBe(3);
  });
});

/** Attack corpus: [hostname (Unicode allowed), expected code, minimum confidence]. */
const ATTACKS: readonly (readonly [string, FindingCode, Confidence])[] = [
  ['pаypal.com', 'homograph-brand', 'high'],
  ['pаypal.com', 'mixed-script', 'medium'],
  ['аррӏе.com', 'homograph-brand', 'high'],
  ['gооglе.com', 'homograph-brand', 'high'],
  ['micrоsoft.com', 'homograph-brand', 'high'],
  ['pàypal.com', 'homograph-brand', 'high'],
  ['paypa1.com', 'homograph-brand', 'high'],
  ['g00gle.com', 'homograph-brand', 'high'],
  ['rnicrosoft.com', 'homograph-brand', 'high'],
  ['arnazon.com', 'homograph-brand', 'high'],
  ['netf1ix.net', 'homograph-brand', 'high'],
  ['сохо.com', 'whole-script-confusable', 'medium'],
  ['paypal-secure-login.com', 'brand-with-keyword', 'medium'],
  ['appleid-verify.com', 'brand-with-keyword', 'low'],
  ['icloud-unlock.net', 'brand-with-keyword', 'medium'],
  ['securepaypal.net', 'brand-with-keyword', 'medium'],
  ['netflixbilling.com', 'brand-with-keyword', 'medium'],
  ['coinbase-wallet-support.io', 'brand-with-keyword', 'medium'],
  ['metamask-recovery.app', 'brand-with-keyword', 'medium'],
  ['paypal.com.account-check.xyz', 'brand-in-subdomain', 'high'],
  ['www.amazon.co.uk.order-help.top', 'brand-in-subdomain', 'high'],
  ['login.microsoftonline.evil-host.ru', 'brand-in-subdomain', 'medium'],
  ['paypal-login.github.io', 'brand-with-keyword', 'medium'],
  ['gooogle.com', 'typosquat', 'low'],
  ['faceboook.com', 'typosquat', 'low'],
  ['linkedln.com', 'typosquat', 'low'],
  ['amazn.com', 'typosquat', 'low'],
  ['bankofamerca.com', 'typosquat', 'low'],
  ['192.168.10.1', 'ip-host', 'low'],
  ['a.b.c.d.e.example.com', 'deep-subdomain', 'low'],
];

describe('analyzeHostname: attack corpus', () => {
  it.each(ATTACKS)('%s → %s (%s or higher)', (host, code, min) => {
    const a = analyzeHostname(domainToASCII(host));
    const hit = a.findings.find((f) => f.code === code);
    expect(hit, JSON.stringify(a.findings)).toBeDefined();
    expect(CONFIDENCE_RANK[hit?.confidence ?? 'low']).toBeGreaterThanOrEqual(CONFIDENCE_RANK[min]);
  });

  it('names the copied brand for medium and high findings', () => {
    expect(analyzeHostname(domainToASCII('pаypal.com')).imitates).toBe('PayPal');
    expect(analyzeHostname('paypal.com.account-check.xyz').imitates).toBe('PayPal');
    expect(analyzeHostname('gooogle.com').imitates).toBeNull();
  });

  it('shows the Unicode form and the registrable domain', () => {
    const a = analyzeHostname('login.xn--pypal-4ve.com');
    expect(a.unicode).toBe('login.pаypal.com');
    expect(a.registrable).toBe('xn--pypal-4ve.com');
  });

  it('knows brand-owned domains', () => {
    expect(analyzeHostname('accounts.google.co.uk').ownedBy).toBe('Google');
    expect(analyzeHostname('lh3.googleusercontent.com').ownedBy).toBe('Google');
    expect(analyzeHostname('www.paypalobjects.com').ownedBy).toBe('PayPal');
    expect(analyzeHostname('accounts.google.co.uk').findings).toEqual([]);
  });

  it('does not treat a user site on a shared host as the brand', () => {
    const a = analyzeHostname('google.github.io');
    expect(a.ownedBy).toBeNull();
    expect(a.findings.map((f) => [f.code, f.confidence])).toEqual([['brand-token', 'low']]);
  });

  it('keeps generic brand words at low confidence', () => {
    for (const h of ['booking-verify.com', 'office-support.net', 'apple-login.org']) {
      const a = analyzeHostname(h);
      expect(
        a.findings.every((f) => f.confidence === 'low'),
        h,
      ).toBe(true);
    }
  });

  it('accepts a trailing dot and upper case', () => {
    expect(analyzeHostname('PAYPA1.COM.').findings[0]?.code).toBe('homograph-brand');
  });

  it('gives nothing for single-label and unknown hosts', () => {
    expect(analyzeHostname('localhost').findings).toEqual([]);
    expect(analyzeHostname('').findings).toEqual([]);
  });
});
