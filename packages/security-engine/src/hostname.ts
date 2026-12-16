/** Lookalike, IDN and homograph checks for one hostname. Pure. */
import type { Confidence, Finding, FindingCode } from '@noad/shared-types';
import { parse } from 'tldts';
import { BRANDS, type Brand, MIN_TYPO_LENGTH, PHISHING_KEYWORDS } from './brands.ts';
import { allConfusable, skeleton } from './confusables.ts';
import { hostnameToUnicode } from './punycode.ts';
import { isSuspiciousMix, labelScripts } from './scripts.ts';

export interface HostnameAnalysis {
  hostname: string;
  /** The hostname with Punycode labels decoded. */
  unicode: string;
  /** eTLD+1 (private suffixes such as github.io included). */
  registrable: string;
  /** The brand that owns this hostname, if it is on the brand list. */
  ownedBy: string | null;
  /** The brand this hostname seems to copy (from a medium or high finding). */
  imitates: string | null;
  findings: Finding[];
}

/** Brand names that are also common words: matches on them are never above low confidence. */
const GENERIC_LABELS = new Set([
  'office',
  'booking',
  'chase',
  'kraken',
  'apple',
  'messenger',
  'citi',
  'steam',
  'live',
]);
/** Top-level domains whose names are in Cyrillic or Greek script. */
const NON_LATIN_TLDS = new Set([
  'рф',
  'бг',
  'срб',
  'укр',
  'мкд',
  'қаз',
  'мон',
  'бел',
  'ελ',
  'ευ',
  'рус',
  'москва',
  'дети',
  'сайт',
  'онлайн',
  'орг',
  'ком',
]);
const TLD_LIKE = new Set([
  'com',
  'net',
  'org',
  'co',
  'io',
  'de',
  'uk',
  'us',
  'fr',
  'it',
  'es',
  'ca',
  'au',
  'jp',
  'in',
  'br',
  'nl',
]);
const KEYWORDS = new Set(PHISHING_KEYWORDS);
const BRAND_CODES = new Set<FindingCode>(['homograph-brand', 'brand-in-subdomain', 'brand-with-keyword']);
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

interface BrandLabel {
  brand: Brand;
  label: string;
  skeleton: string;
}

const BRAND_LABELS: readonly BrandLabel[] = BRANDS.flatMap((brand) =>
  brand.labels.map((label) => ({ brand, label, skeleton: skeleton(label) })),
);
const BY_LABEL = new Map(BRAND_LABELS.map((b) => [b.label, b]));
const BY_SKELETON = new Map(BRAND_LABELS.map((b) => [b.skeleton, b]));
const OWNED_DOMAINS = new Map(BRANDS.flatMap((b) => (b.domains ?? []).map((d) => [d, b] as const)));

/** Optimal string alignment distance (Levenshtein plus adjacent swaps), capped at `max + 1`. */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows: number[][] = [];
  for (let i = 0; i <= a.length; i++) {
    const row: number[] = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      if (i === 0) {
        row.push(j);
        continue;
      }
      const prev = rows[i - 1] as number[];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min((prev[j] as number) + 1, (row[j - 1] as number) + 1, (prev[j - 1] as number) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, ((rows[i - 2] as number[])[j - 2] as number) + 1);
      }
      row.push(v);
      rowMin = Math.min(rowMin, v);
    }
    if (i > 0 && rowMin > max) return max + 1;
    rows.push(row);
  }
  return Math.min((rows[a.length] as number[])[b.length] as number, max + 1);
}

function brandConfidence(b: BrandLabel, wanted: Confidence): Confidence {
  return GENERIC_LABELS.has(b.label) ? 'low' : wanted;
}

function tokens(label: string): string[] {
  return label.split(/[-_]+/).filter((t) => t !== '');
}

/** A brand name glued to a phishing word: `securepaypal`, `appleid`. */
function gluedBrand(token: string): BrandLabel | undefined {
  return BRAND_LABELS.find(
    (b) =>
      b.label.length >= 4 &&
      token !== b.label &&
      ((token.startsWith(b.label) && KEYWORDS.has(token.slice(b.label.length))) ||
        (token.endsWith(b.label) && KEYWORDS.has(token.slice(0, -b.label.length)))),
  );
}

/** The brand named by a token: exact name, a lookalike spelling (`paypa1`), or glued to a phishing word. */
function brandToken(token: string): BrandLabel | undefined {
  return BY_LABEL.get(token) ?? BY_SKELETON.get(skeleton(token)) ?? gluedBrand(token);
}

function keywordIn(parts: readonly string[]): string | undefined {
  return parts.find((p) => KEYWORDS.has(p));
}

/** Analyses a hostname as the URL parser gives it (lower case, Punycode labels). */
export function analyzeHostname(input: string): HostnameAnalysis {
  const hostname = input.toLowerCase().replace(/\.$/, '');
  const unicode = hostnameToUnicode(hostname);
  const findings: Finding[] = [];
  const result = (registrable: string, ownedBy: string | null): HostnameAnalysis => {
    const imitating = findings.find((f) => f.confidence !== 'low' && BRAND_CODES.has(f.code));
    return {
      hostname,
      unicode,
      registrable,
      ownedBy,
      imitates: imitating?.evidence ?? null,
      findings,
    };
  };

  if (IPV4.test(hostname) || hostname.includes(':') || hostname.startsWith('[')) {
    findings.push({
      code: 'ip-host',
      confidence: 'low',
      message: 'The site uses a bare IP address, not a name.',
      evidence: hostname,
    });
    return result(hostname, null);
  }

  const parsed = parse(hostname, { allowPrivateDomains: true });
  const registrable = parsed.domain;
  const label = parsed.domainWithoutSuffix;
  if (registrable === null || label === null || label === '') return result(hostname, null);

  // The brand's own domains are never lookalikes.
  const ownedDomain = OWNED_DOMAINS.get(registrable) ?? OWNED_DOMAINS.get(hostname);
  if (ownedDomain) return result(registrable, ownedDomain.name);
  const ownedLabel = BY_LABEL.get(label);
  if (ownedLabel && parsed.isIcann === true) return result(registrable, ownedLabel.brand.name);

  const unicodeLabel = hostnameToUnicode(label);
  const subLabels = parsed.subdomain ? parsed.subdomain.split('.').filter((l) => l !== '') : [];
  const allParts = [...subLabels.flatMap(tokens), ...tokens(label)];
  const keyword = keywordIn(allParts);
  const tld =
    hostnameToUnicode(parsed.publicSuffix ?? '')
      .split('.')
      .pop() ?? '';

  // 1. Homographs and script mixing (IDN labels).
  let homograph = false;
  if (unicodeLabel !== label) {
    const scripts = labelScripts(unicodeLabel);
    const sk = skeleton(unicodeLabel);
    const brand = BY_SKELETON.get(sk);
    if (brand) {
      homograph = true;
      findings.push({
        code: 'homograph-brand',
        confidence: 'high',
        message: `The name "${unicodeLabel}" uses look-alike letters to copy ${brand.brand.name}.`,
        evidence: brand.brand.name,
      });
    }
    if (isSuspiciousMix(scripts)) {
      findings.push({
        code: 'mixed-script',
        confidence: 'medium',
        message: `The name "${unicodeLabel}" mixes alphabets (${[...scripts].join(' + ')}).`,
        evidence: unicodeLabel,
      });
    } else if (!brand && allConfusable(unicodeLabel)) {
      findings.push({
        code: 'whole-script-confusable',
        confidence: NON_LATIN_TLDS.has(tld) ? 'low' : 'medium',
        message: `The name "${unicodeLabel}" is written only with letters that look Latin (it reads as "${sk}").`,
        evidence: sk,
      });
    }
  } else {
    // ASCII lookalike spellings: paypa1, rnicrosoft, g00gle.
    const brand = BY_SKELETON.get(skeleton(label));
    if (brand && brand.label !== label) {
      homograph = true;
      findings.push({
        code: 'homograph-brand',
        confidence: brandConfidence(brand, 'high'),
        message: `The name "${label}" is a look-alike spelling of ${brand.brand.name} ("${brand.label}").`,
        evidence: brand.brand.name,
      });
    }
  }

  // 2. A brand name inside the registrable label: paypal-secure.com, securepaypal.com.
  if (!homograph) {
    const labelTokens = tokens(unicodeLabel);
    const tokenBrand =
      labelTokens.length > 1 ? labelTokens.map(brandToken).find((b) => b !== undefined) : undefined;
    const glued = tokenBrand ? undefined : gluedBrand(label);
    const found = tokenBrand ?? glued;
    if (found) {
      if (keyword !== undefined || glued) {
        findings.push({
          code: 'brand-with-keyword',
          confidence: brandConfidence(found, 'medium'),
          message: `The name joins ${found.brand.name} with "${keyword ?? label.replace(found.label, '')}", but ${found.brand.name} does not own it.`,
          evidence: found.brand.name,
        });
      } else {
        findings.push({
          code: 'brand-token',
          confidence: 'low',
          message: `The name contains "${found.label}", but ${found.brand.name} does not own it.`,
          evidence: found.brand.name,
        });
      }
    } else if (ownedLabel) {
      // A brand name on a shared host (paypal.github.io).
      findings.push({
        code: 'brand-token',
        confidence: 'low',
        message: `"${label}" is a user site on ${parsed.publicSuffix ?? ''}, not ${ownedLabel.brand.name}.`,
        evidence: ownedLabel.brand.name,
      });
    } else if (/^[a-z0-9-]+$/.test(label)) {
      // 3. Typosquats: one edit from a long brand name.
      const typo = BRAND_LABELS.find((b) => {
        if (b.label.length < MIN_TYPO_LENGTH) return false;
        const d = editDistance(label, b.label);
        return d === 1 || (d === 2 && b.label.length >= 10);
      });
      if (typo) {
        findings.push({
          code: 'typosquat',
          confidence: 'low',
          message: `The name "${label}" is close to ${typo.brand.name} ("${typo.label}").`,
          evidence: typo.brand.name,
        });
      }
    }
  }

  // 4. A brand in the subdomain: paypal.com.account-check.xyz, login.paypal.evil.io.
  for (let i = 0; i < subLabels.length; i++) {
    const brand = tokens(subLabels[i] as string)
      .map(brandToken)
      .find((b) => b !== undefined);
    if (!brand) continue;
    const next = subLabels[i + 1];
    const looksLikeDomain = next !== undefined && TLD_LIKE.has(next);
    findings.push({
      code: 'brand-in-subdomain',
      confidence: looksLikeDomain
        ? brandConfidence(brand, 'high')
        : keyword !== undefined
          ? brandConfidence(brand, 'medium')
          : 'low',
      message: looksLikeDomain
        ? `The address starts with "${subLabels[i] ?? ''}.${next}", but the site is ${registrable}.`
        : `The address names ${brand.brand.name} before the real site, ${registrable}.`,
      evidence: brand.brand.name,
    });
    break;
  }

  if (subLabels.length >= 5) {
    findings.push({
      code: 'deep-subdomain',
      confidence: 'low',
      message: `The address has ${subLabels.length} levels before the real site, ${registrable}.`,
      evidence: registrable,
    });
  }

  return result(registrable, null);
}
