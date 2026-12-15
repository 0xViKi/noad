/**
 * Refreshes the bundled filter-list snapshots.
 *
 *   node scripts/update-lists.ts [list-id ...]
 *
 * Downloads every catalogue list (or the ones named), inlines `!#include`
 * files from the same directory (as uBO does), and writes
 * apps/extension/lists/<id>.txt plus lists.lock.json (source, sha256, size,
 * date). Builds read only these snapshots, so a build is reproducible and
 * needs no network. Run scripts/check-regexes.ts afterwards.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { CATALOG } from '../packages/catalog/src/index.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
export const LISTS_DIR = `${root}apps/extension/lists`;
const MAX_BYTES = 16 * 1024 * 1024;
const MAX_INCLUDE_DEPTH = 2;
const INCLUDE = /^!#include\s+(\S+)\s*$/;
const SAFE_INCLUDE = /^[\w.-]+(?:\/[\w.-]+)*$/;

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

/** Inlines `!#include` lines in place; returns the text and the URLs used. */
async function resolveIncludes(url: string, text: string, depth: number, used: string[]): Promise<string> {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = INCLUDE.exec(line.trim());
    if (!m) {
      out.push(line);
      continue;
    }
    const target = m[1] ?? '';
    if (depth >= MAX_INCLUDE_DEPTH || !SAFE_INCLUDE.test(target) || target.split('/').includes('..')) {
      out.push(line); // left for the parser to report (NOAD-P007)
      continue;
    }
    const childUrl = new URL(target, url).href;
    const child = await fetchText(childUrl);
    used.push(childUrl);
    out.push(`! >>> included: ${target}`);
    out.push(await resolveIncludes(childUrl, child, depth + 1, used));
    out.push(`! <<< end of ${target}`);
  }
  return out.join('\n');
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
    const used: string[] = [];
    const raw = await fetchText(entry.url);
    const text = `${(await resolveIncludes(entry.url, raw, 0, used)).replace(/\s+$/, '')}\n`;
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
