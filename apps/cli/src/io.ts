/** What the CLI needs from the outside world (files, output); tests pass their own. */
export interface Io {
  readText(path: string): Promise<string>;
  writeText(path: string, text: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  listDir(path: string): Promise<string[]>;
  out(text: string): void;
  err(text: string): void;
  /** Directory of the bundled list snapshots (`apps/extension/lists`). */
  listsDir: string | null;
  /** Directory of the built extensions (`dist`), for `diagnose`. */
  distDir: string | null;
  nodeVersion: string;
  now(): number;
}

/** A usage error: printed with a hint, exit code 2. */
export class UsageError extends Error {
  override readonly name = 'UsageError';
}

/** Largest input file read (characters): lists and backups are untrusted. */
export const MAX_INPUT_CHARS = 32 * 1024 * 1024;

export async function readInput(io: Io, path: string): Promise<string> {
  const text = await io.readText(path).catch((e: unknown) => {
    throw new UsageError(`Cannot read ${path}: ${e instanceof Error ? e.message : String(e)}`);
  });
  if (text.length > MAX_INPUT_CHARS) throw new UsageError(`${path} is too large (over 32 MB).`);
  return text;
}
