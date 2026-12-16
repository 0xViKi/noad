import * as v from 'valibot';
import { MAX_CUSTOM_LISTS } from './config.ts';

/** Dashboard → Import/Export: a full NoAd backup file. */
export const NOAD_BACKUP_FORMAT = 'noad-backup';
export const NOAD_BACKUP_VERSION = 1;
/** Largest backup file accepted (characters). */
export const MAX_NOAD_BACKUP_CHARS = 20 * 1024 * 1024;

/**
 * The file's outer shape. `config` is checked separately: it goes through the
 * same migrations and validation as stored settings.
 */
export const NoadBackupSchema = v.strictObject({
  format: v.literal(NOAD_BACKUP_FORMAT),
  version: v.literal(NOAD_BACKUP_VERSION),
  exportedAt: v.pipe(v.number(), v.integer(), v.minValue(0)),
  /** NoAd version that wrote the file (information only). */
  app: v.pipe(v.string(), v.maxLength(40)),
  config: v.unknown(),
  /** Text of lists that have no download address (imported files, My filters). */
  localLists: v.pipe(
    v.array(
      v.strictObject({
        id: v.pipe(v.string(), v.regex(/^custom-[a-z0-9]{1,16}$/)),
        text: v.pipe(v.string(), v.maxLength(10 * 1024 * 1024)),
      }),
    ),
    v.maxLength(MAX_CUSTOM_LISTS),
  ),
});
export type NoadBackup = v.InferOutput<typeof NoadBackupSchema>;

export interface NoadBackupImportResult {
  /** Restore point holding the settings the import replaced. */
  backupKey: string;
  /** Lists that could not be restored, and why. Settings are imported regardless. */
  problems: string[];
}

/** The file's outer shape checked, or null. */
export function parseNoadBackup(raw: unknown): NoadBackup | null {
  const r = v.safeParse(NoadBackupSchema, raw);
  return r.success ? r.output : null;
}
