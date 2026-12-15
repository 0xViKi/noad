import * as v from 'valibot';

/**
 * A pure, synchronous transformation from schema version `from` to `from + 1`.
 * Migrations must not throw for any input that validated at version `from`;
 * if they do, the repository keeps a backup and falls back to defaults.
 */
export interface Migration {
  from: number;
  describe: string;
  migrate(input: Record<string, unknown>): Record<string, unknown>;
}

export type MigrationOutcome<T> =
  | { status: 'missing' }
  | { status: 'ok'; value: T; applied: number[] }
  | { status: 'newer'; version: number }
  | { status: 'invalid'; reason: string }
  | { status: 'migration-failed'; from: number; reason: string };

export interface MigrateOptions<T> {
  migrations: readonly Migration[];
  targetVersion: number;
  schema: v.GenericSchema<unknown, T>;
}

/** Throws if the chain has gaps or duplicates. Called at module load, so a bad chain fails CI immediately. */
export function assertMigrationChain(migrations: readonly Migration[], targetVersion: number): void {
  const froms = migrations.map((m) => m.from).sort((a, b) => a - b);
  for (let i = 0; i < froms.length; i++) {
    if (froms[i] !== i + 1) throw new Error(`Migration chain broken at index ${i}: expected from=${i + 1}.`);
  }
  if (froms.length !== Math.max(0, targetVersion - 1)) {
    throw new Error(`Migration chain ends at ${froms.length + 1}, target is ${targetVersion}.`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function migrate<T>(raw: unknown, opts: MigrateOptions<T>): MigrationOutcome<T> {
  if (raw === undefined || raw === null) return { status: 'missing' };
  if (!isRecord(raw)) return { status: 'invalid', reason: 'Stored value is not an object.' };
  const version = raw['schemaVersion'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { status: 'invalid', reason: 'Missing or invalid schemaVersion.' };
  }
  if (version > opts.targetVersion) return { status: 'newer', version };

  let current: Record<string, unknown> = structuredClone(raw);
  const applied: number[] = [];
  for (let from = version; from < opts.targetVersion; from++) {
    const step = opts.migrations.find((m) => m.from === from);
    if (!step) return { status: 'migration-failed', from, reason: `No migration from v${from}.` };
    try {
      current = step.migrate(current);
      current['schemaVersion'] = from + 1;
      applied.push(from);
    } catch (error) {
      return {
        status: 'migration-failed',
        from,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  }

  const parsed = v.safeParse(opts.schema, current);
  if (!parsed.success) {
    const first = parsed.issues[0];
    const reason = first
      ? `${v.getDotPath(first) ?? '(root)'}: ${first.message}`
      : 'Schema validation failed.';
    const lastApplied = applied.at(-1);
    return lastApplied === undefined
      ? { status: 'invalid', reason }
      : {
          status: 'migration-failed',
          from: lastApplied,
          reason: `Result of migration failed validation: ${reason}`,
        };
  }
  return { status: 'ok', value: parsed.output, applied };
}
