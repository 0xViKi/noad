/**
 * Diagnostic code registry.
 *
 * Codes are stable identifiers shown to users and referenced in docs. They are
 * never reused for a different meaning. Prefixes:
 *  - `NOAD-C` configuration and storage
 *  - `NOAD-R` RPC / messaging
 *  - `NOAD-P` filter parsing (Phase 3)
 *  - `NOAD-K` rule compilation (Phase 3)
 */
export type Severity = 'error' | 'warning' | 'info';

export interface DiagnosticDefinition {
  severity: Severity;
  title: string;
}

export const DIAGNOSTICS = {
  'NOAD-C001': {
    severity: 'error',
    title: 'Stored configuration was invalid and has been reset (a backup was kept).',
  },
  'NOAD-C002': {
    severity: 'error',
    title: 'A configuration migration failed; defaults are in use and a backup was kept.',
  },
  'NOAD-C003': {
    severity: 'warning',
    title:
      'Stored configuration is from a newer version of NoAd; it was left untouched and defaults are used.',
  },
  'NOAD-P001': { severity: 'warning', title: 'Unknown filter option; the rule was dropped.' },
  'NOAD-P002': {
    severity: 'warning',
    title: 'Filter option is not supported by NoAd yet; the rule was dropped.',
  },
  'NOAD-P003': { severity: 'warning', title: 'Invalid option value; the rule was dropped.' },
  'NOAD-P004': { severity: 'warning', title: 'Invalid regular expression; the rule was dropped.' },
  'NOAD-P005': { severity: 'warning', title: 'Rule would match every request; it was dropped.' },
  'NOAD-P006': {
    severity: 'warning',
    title: 'Contradictory options (no resource type left); the rule was dropped.',
  },
  'NOAD-P007': {
    severity: 'warning',
    title: '!#include ignored: only relative paths in the same directory as the list are allowed.',
  },
  'NOAD-P008': { severity: 'warning', title: 'Malformed preprocessor directive.' },
  'NOAD-P009': { severity: 'warning', title: 'Malformed cosmetic rule; it was dropped.' },
  'NOAD-P010': {
    severity: 'info',
    title: 'Option partially supported; the rule was kept with reduced precision.',
  },
  'NOAD-P011': { severity: 'warning', title: 'Invalid hostname; the entry was dropped.' },
  'NOAD-P012': { severity: 'warning', title: 'Line too long; it was dropped.' },
  'NOAD-K001': {
    severity: 'warning',
    title: 'Rule cannot be expressed in declarativeNetRequest; not enforced on this browser.',
  },
  'NOAD-K002': {
    severity: 'warning',
    title: 'Regex uses features declarativeNetRequest (RE2) does not support; not enforced.',
  },
  'NOAD-K003': { severity: 'warning', title: 'URL filter contains non-ASCII characters; not enforced.' },
  'NOAD-K004': { severity: 'warning', title: 'Rule budget exhausted; rule not enforced.' },
  'NOAD-K005': { severity: 'warning', title: 'Regex rule budget exhausted; rule not enforced.' },
  'NOAD-K006': {
    severity: 'info',
    title: 'Entity domain (example.*) expanded to a fixed list of common suffixes.',
  },
  'NOAD-K007': {
    severity: 'info',
    title: 'Redirect resource not available; the request is blocked instead.',
  },
  'NOAD-R001': { severity: 'error', title: 'Unknown RPC method.' },
  'NOAD-R002': { severity: 'error', title: 'RPC request failed validation.' },
  'NOAD-R003': { severity: 'error', title: 'RPC method is not allowed from this sender.' },
  'NOAD-R004': { severity: 'error', title: 'RPC handler failed.' },
} as const satisfies Record<string, DiagnosticDefinition>;

export type DiagnosticCode = keyof typeof DIAGNOSTICS;

export interface Diagnostic {
  code: DiagnosticCode;
  message: string;
}
