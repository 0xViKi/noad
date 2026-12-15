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
