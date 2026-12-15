import { DIAGNOSTICS, type DiagnosticCode } from '@noad/shared-types';

/** A diagnostic attached to one line. `detail` is the offending fragment. */
export interface Note {
  code: DiagnosticCode;
  detail: string;
}

export function note(code: DiagnosticCode, detail: string): Note {
  return { code, detail };
}

export function describeNote(n: Note): string {
  return `${DIAGNOSTICS[n.code].title} (${n.detail})`;
}
