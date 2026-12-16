/**
 * Sanity gates (ARCHITECTURE §8): a downloaded list that fails one is not
 * activated. It is held instead, with the reasons, until the next good
 * download, or until the user accepts it anyway.
 */
import { defaultPreprocessorEnv, parseList, type ListMetadata } from '@noad/rule-parser';

export interface ListAnalysis {
  lines: number;
  /** Network plus cosmetic rules. */
  rules: number;
  network: number;
  cosmetic: number;
  /** Content lines the parser could not use. */
  dropped: number;
  /** Usable share of the non-comment lines, 0–1. */
  validRatio: number;
  metadata: ListMetadata;
}

/** Parses a list for its statistics (rules are discarded). */
export function analyzeList(id: string, text: string): ListAnalysis {
  const parsed = parseList(text, {
    listId: id,
    layer: 'subscription',
    env: defaultPreprocessorEnv('chromium', 'dnr'),
    maxDiagnostics: 0,
  });
  const { network, cosmetic, dropped, lines } = parsed.stats;
  const content = network + cosmetic + dropped;
  return {
    lines,
    rules: network + cosmetic,
    network,
    cosmetic,
    dropped,
    validRatio: content === 0 ? 0 : (network + cosmetic) / content,
    metadata: parsed.metadata,
  };
}

export type GateCode = 'no-rules' | 'mostly-invalid' | 'shrank' | 'grew' | 'too-many-rules';

export interface GateFailure {
  code: GateCode;
  message: string;
}

export interface GateOptions {
  /** Minimum usable share of content lines (checked from 20 content lines up). */
  minValidRatio: number;
  /** A list may lose at most this share of its rules in one update (0.5 = half). */
  maxShrink: number;
  /** A list may grow to at most this multiple of its rules in one update. */
  maxGrowth: number;
  /** Upper bound on one list's rules, protecting memory. */
  maxRules: number;
}

export const DEFAULT_GATES: GateOptions = {
  minValidRatio: 0.5,
  maxShrink: 0.5,
  maxGrowth: 4,
  maxRules: 500_000,
};

/** Change checks need a previous version with at least this many rules to be meaningful. */
const MIN_RULES_FOR_CHANGE_CHECK = 100;

export function checkGates(
  next: ListAnalysis,
  previous: { rules: number } | null,
  opts: GateOptions = DEFAULT_GATES,
): GateFailure[] {
  const out: GateFailure[] = [];
  if (next.rules === 0) out.push({ code: 'no-rules', message: 'The list contains no usable rules.' });
  const content = next.rules + next.dropped;
  if (content >= 20 && next.validRatio < opts.minValidRatio) {
    out.push({
      code: 'mostly-invalid',
      message: `Only ${Math.round(next.validRatio * 100)}% of its lines are valid rules.`,
    });
  }
  if (next.rules > opts.maxRules) {
    out.push({ code: 'too-many-rules', message: `${next.rules} rules is over the ${opts.maxRules} limit.` });
  }
  if (previous && previous.rules >= MIN_RULES_FOR_CHANGE_CHECK && next.rules > 0) {
    if (next.rules < previous.rules * (1 - opts.maxShrink)) {
      out.push({
        code: 'shrank',
        message: `Rules fell from ${previous.rules} to ${next.rules} in one update.`,
      });
    }
    if (next.rules > previous.rules * opts.maxGrowth) {
      out.push({
        code: 'grew',
        message: `Rules rose from ${previous.rules} to ${next.rules} in one update.`,
      });
    }
  }
  return out;
}
