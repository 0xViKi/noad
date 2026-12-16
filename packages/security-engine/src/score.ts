/**
 * Privacy score for one page. The method is documented in docs/PRIVACY_SCORE.md; change both together.
 * Every point taken off is an item in the breakdown, so the score is never a black box.
 */
import type { Finding, PrivacyScore, ScoreItem, TlsInfo } from '@noad/shared-types';

export interface ScoreInputs {
  https: boolean;
  /** Firefox only; `null` when not known. */
  tls: Pick<TlsInfo, 'state'> | null;
  /** `null` when the page did not report (no site access). */
  mixedContent: number | null;
  /** Requests NoAd blocked on this page, per category. */
  trackersBlocked: number;
  adsBlocked: number;
  /** Third-party sites (eTLD+1) whose resources loaded; `null` when not known. */
  thirdPartySites: number | null;
  /** Permissions the site holds; `null` when not known. */
  grantedPermissions: readonly string[] | null;
  findings: readonly Finding[];
}

/** Points per item. Documented in docs/PRIVACY_SCORE.md. */
export const SCORE_WEIGHTS = {
  connection: { max: 30, http: 30, broken: 30, weak: 10 },
  mixedContent: { max: 10, first: 5, each: 1 },
  trackers: { max: 25, each: 2 },
  ads: { max: 10, each: 1 },
  thirdParties: { max: 15, free: 2, each: 1 },
  permissions: { max: 10, sensitive: 5, other: 2 },
  warnings: { max: 40, high: 25, medium: 10 },
} as const;

/** Permissions that expose the person or their devices. */
const SENSITIVE_PERMISSIONS = new Set([
  'geolocation',
  'camera',
  'microphone',
  'notifications',
  'clipboard-read',
]);

export const GRADE_BOUNDS: readonly (readonly [PrivacyScore['grade'], number])[] = [
  ['A', 90],
  ['B', 75],
  ['C', 60],
  ['D', 40],
  ['F', 0],
];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function privacyScore(input: ScoreInputs): PrivacyScore {
  const W = SCORE_WEIGHTS;
  const items: ScoreItem[] = [];
  const notMeasured: string[] = [];

  // Connection.
  let conn = 0;
  let connDetail = 'The page uses HTTPS.';
  if (!input.https) {
    conn = W.connection.http;
    connDetail = 'The page uses unencrypted HTTP: others on the network can read and change it.';
  } else if (input.tls?.state === 'broken' || input.tls?.state === 'insecure') {
    conn = W.connection.broken;
    connDetail = 'The browser reports a broken or insecure connection.';
  } else if (input.tls?.state === 'weak') {
    conn = W.connection.weak;
    connDetail = 'The connection uses an old protocol or a weak cipher.';
  }
  items.push({
    id: 'connection',
    label: 'Connection',
    points: conn,
    max: W.connection.max,
    detail: connDetail,
  });

  // Mixed content.
  if (input.mixedContent === null) notMeasured.push('Mixed content: NoAd has no access to this site.');
  else {
    const n = input.https ? input.mixedContent : 0;
    items.push({
      id: 'mixed-content',
      label: 'Mixed content',
      points:
        n === 0 ? 0 : Math.min(W.mixedContent.max, W.mixedContent.first + (n - 1) * W.mixedContent.each),
      max: W.mixedContent.max,
      detail:
        n === 0 ? 'No resources loaded over HTTP.' : `${plural(n, 'resource')} loaded over unencrypted HTTP.`,
    });
  }

  // Trackers and ads the page tried to load.
  const t = input.trackersBlocked;
  items.push({
    id: 'trackers',
    label: 'Trackers',
    points: Math.min(W.trackers.max, t * W.trackers.each),
    max: W.trackers.max,
    detail:
      t === 0
        ? 'The page tried no tracker that NoAd knows.'
        : `The page tried ${plural(t, 'tracker request')}; NoAd blocked them.`,
  });
  const a = input.adsBlocked;
  items.push({
    id: 'ads',
    label: 'Ads',
    points: Math.min(W.ads.max, a * W.ads.each),
    max: W.ads.max,
    detail:
      a === 0
        ? 'The page tried no ad request that NoAd knows.'
        : `The page tried ${plural(a, 'ad request')}; NoAd blocked them.`,
  });

  // Third parties that loaded.
  if (input.thirdPartySites === null) notMeasured.push('Third parties: NoAd has no access to this site.');
  else {
    const n = input.thirdPartySites;
    items.push({
      id: 'third-parties',
      label: 'Third parties',
      points: Math.min(W.thirdParties.max, Math.max(0, n - W.thirdParties.free) * W.thirdParties.each),
      max: W.thirdParties.max,
      detail:
        n === 0
          ? 'The page loaded nothing from other sites.'
          : `The page loaded content from ${plural(n, 'other site')} (the first ${W.thirdParties.free} are free).`,
    });
  }

  // Site permissions.
  if (input.grantedPermissions === null)
    notMeasured.push('Site permissions: NoAd has no access to this site.');
  else {
    const g = input.grantedPermissions;
    const pts = g.reduce(
      (s, p) => s + (SENSITIVE_PERMISSIONS.has(p) ? W.permissions.sensitive : W.permissions.other),
      0,
    );
    items.push({
      id: 'permissions',
      label: 'Site permissions',
      points: Math.min(W.permissions.max, pts),
      max: W.permissions.max,
      detail:
        g.length === 0 ? 'You gave this site no special permission.' : `You gave this site: ${g.join(', ')}.`,
    });
  }

  // Security warnings (medium and high only; low findings are information).
  const high = input.findings.filter((f) => f.confidence === 'high').length;
  const medium = input.findings.filter((f) => f.confidence === 'medium').length;
  items.push({
    id: 'warnings',
    label: 'Security warnings',
    points: Math.min(W.warnings.max, high * W.warnings.high + medium * W.warnings.medium),
    max: W.warnings.max,
    detail:
      high + medium === 0
        ? 'No security warning.'
        : `${plural(high, 'high-confidence warning')} and ${plural(medium, 'medium-confidence warning')}.`,
  });

  const score = Math.max(0, 100 - items.reduce((s, i) => s + i.points, 0));
  const grade = GRADE_BOUNDS.find(([, min]) => score >= min)?.[0] ?? 'F';
  return { score, grade, items, notMeasured };
}
