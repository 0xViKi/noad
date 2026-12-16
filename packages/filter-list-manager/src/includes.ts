/**
 * `!#include` resolution, shared by the build-time snapshot script and runtime
 * updates. As in uBO, a list may include files from its own directory (or
 * below) on the same origin only, two levels deep. Included text is inlined
 * between marker comments so the stored list is self-contained.
 */

export const MAX_INCLUDE_DEPTH = 2;
const INCLUDE = /^!#include\s+(\S+)\s*$/;
const SAFE_INCLUDE = /^[\w.-]+(?:\/[\w.-]+)*$/;

/** The URL an include line may load, or null if it is not allowed. */
export function includeUrl(parentUrl: string, target: string): string | null {
  if (!SAFE_INCLUDE.test(target) || target.split('/').some((s) => s === '..' || s === '.')) return null;
  let parent: URL;
  let child: URL;
  try {
    parent = new URL(parentUrl);
    child = new URL(target, parent);
  } catch {
    return null;
  }
  const dir = parent.href.slice(0, parent.href.lastIndexOf('/') + 1);
  if (child.origin !== parent.origin || !child.href.startsWith(dir)) return null;
  return child.href;
}

export interface ResolvedIncludes {
  text: string;
  /** Every included URL, in the order fetched. */
  urls: string[];
}

/**
 * Inlines include lines in `text` (downloaded from `url`). Lines that are not
 * allowed, or are too deep, stay as they are; the parser reports them.
 * `maxTotalChars` caps the combined size so includes cannot bypass the size limit.
 */
export async function resolveIncludes(
  url: string,
  text: string,
  load: (url: string) => Promise<string>,
  maxTotalChars: number,
): Promise<ResolvedIncludes> {
  const urls: string[] = [];
  let total = text.length;
  const visit = async (from: string, body: string, depth: number): Promise<string> => {
    const out: string[] = [];
    for (const line of body.split(/\r?\n/)) {
      const m = INCLUDE.exec(line.trim());
      if (!m) {
        out.push(line);
        continue;
      }
      const target = m[1] ?? '';
      const childUrl = depth < MAX_INCLUDE_DEPTH ? includeUrl(from, target) : null;
      if (childUrl === null || urls.includes(childUrl)) {
        out.push(line);
        continue;
      }
      const child = await load(childUrl);
      urls.push(childUrl);
      total += child.length;
      if (total > maxTotalChars) throw new RangeError(`Included files exceed ${maxTotalChars} characters.`);
      out.push(`! >>> included: ${target}`);
      out.push(await visit(childUrl, child, depth + 1));
      out.push(`! <<< end of ${target}`);
    }
    return out.join('\n');
  };
  return { text: await visit(url, text, 0), urls };
}
