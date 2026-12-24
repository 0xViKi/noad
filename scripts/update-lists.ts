/**
 * Refreshes the bundled filter-list snapshots.
 *
 *   node scripts/update-lists.ts [list-id ...]
 *
 * Downloads every catalogue list (or the ones named), inlines `!#include`
 * files from the same directory (as uBO does, and as runtime updates do), and writes
 * apps/extension/lists/<id>.txt plus lists.lock.json (source, sha256, size,
 * date). NoAd's own lists are copied from filters/. Builds read only these snapshots, so a build is reproducible and
 * needs no network. Run scripts/check-regexes.ts afterwards.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { CATALOG, checkListLicense, noAdListById } from '../packages/catalog/src/index.ts';
import { resolveIncludes } from '../packages/filter-list-manager/src/includes.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
export const LISTS_DIR = `${root}apps/extension/lists`;
const MAX_BYTES = 16 * 1024 * 1024;
export interface LockEntry {
  id: string;
  url: string;
  includes: string[];
  sha256: string;
  bytes: number;
  lines: number;
  fetchedAt: string;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error(`${url}: larger than ${MAX_BYTES} bytes`);
  return text;
}

async function main(): Promise<void> {
  const wanted = process.argv.slice(2);
  const entries = wanted.length > 0 ? CATALOG.filter((e) => wanted.includes(e.id)) : CATALOG;
  if (entries.length !== Math.max(wanted.length, entries.length)) throw new Error('Unknown list id.');
  await mkdir(LISTS_DIR, { recursive: true });

  const lockPath = `${LISTS_DIR}/lists.lock.json`;
  let lock: LockEntry[] = [];
  try {
    lock = JSON.parse(await readFile(lockPath, 'utf8')) as LockEntry[];
  } catch {
    // first run
  }

  for (const entry of entries) {
    // NoAd's own lists come from filters/ in this repository, not from the network.
    const own = noAdListById(entry.id);
    const raw = own ? await readFile(`${root}filters/${own.file}`, 'utf8') : await fetchText(entry.url);
    const { text: inlined, urls: used } = await resolveIncludes(entry.url, raw, fetchText, MAX_BYTES);
    const text = `${inlined.replace(/\s+$/, '')}\n`;
    // A licence change must be reviewed before the list is redistributed again.
    const licenseProblem = checkListLicense(entry, text);
    if (licenseProblem) throw new Error(licenseProblem);
    await writeFile(`${LISTS_DIR}/${entry.id}.txt`, text);
    const item: LockEntry = {
      id: entry.id,
      url: entry.url,
      includes: used,
      sha256: createHash('sha256').update(text).digest('hex'),
      bytes: Buffer.byteLength(text),
      lines: text.split('\n').length - 1,
      fetchedAt: new Date().toISOString(),
    };
    lock = [...lock.filter((l) => l.id !== entry.id), item];
    console.log(
      `${entry.id.padEnd(20)} ${String(item.lines).padStart(7)} lines  ${(item.bytes / 1024).toFixed(0)} KiB`,
    );
  }
  const order = new Map(CATALOG.map((e, i) => [e.id, i]));
  lock = lock.filter((l) => order.has(l.id)).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  await writeFile(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
}

if (import.meta.url === `file://${process.argv[1] ?? ''}`) await main();
