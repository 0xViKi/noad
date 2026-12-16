/**
 * Injected into pages next to the scriptlet files (`scriptlets/<name>`):
 * with `scripting.executeScript({ func })` without waiting for the files
 * (whichever arrives second runs the calls, so a call never waits for a
 * round trip), or after them in a user script. Each scriptlet has its own
 * registry, `<key>:<name>`, removed once its calls have run.
 * Must stay self-contained (the browser serialises its source).
 */
interface Registry {
  globals: Record<string, unknown>;
  fn: unknown;
  calls: string[][] | null;
  done: Set<number>;
}

export function runScriptlets(key: string, globals: Record<string, unknown>, calls: string[][]): void {
  const g = self as unknown as Record<string, unknown>;
  const byName = new Map<string, string[][]>();
  for (const c of calls) {
    const name = c[0] ?? '';
    const list = byName.get(name);
    if (list === undefined) byName.set(name, [c]);
    else list.push(c);
  }
  for (const [name, own] of byName) {
    const k = `${key}:${name}`;
    let reg = g[k] as Registry | undefined;
    if (reg === undefined) {
      // A page that defined the property first gets nothing.
      if (Object.getOwnPropertyDescriptor(g, k) !== undefined) continue;
      reg = { globals: {}, fn: null, calls: null, done: new Set() };
      Object.defineProperty(g, k, { value: reg, configurable: true });
    }
    if (typeof reg !== 'object' || reg === null || reg.calls !== null) continue;
    Object.assign(reg.globals, globals);
    reg.calls = own;
    const r = reg;
    if (typeof r.fn === 'function') {
      own.forEach((c, i) => {
        if (r.done.has(i)) return;
        r.done.add(i);
        try {
          (r.fn as (...a: string[]) => unknown)(...c.slice(1));
        } catch {
          // A scriptlet failing must not stop the others.
        }
      });
    }
    if (r.done.size === own.length) delete g[k];
  }
}
