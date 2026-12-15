/**
 * `!#if` / `!#else` / `!#endif` / `!#include` directives (uBO and AdGuard).
 *
 * Unknown tokens evaluate to false, which is what both uBO and AdGuard do, so
 * blocks meant for other products are skipped.
 */

export type PreprocessorEnv = Readonly<Record<string, boolean>>;

/** Which engine will run the rules: affects tokens such as `env_mv3`. */
export type EngineFlavour = 'dnr' | 'webrequest';

export function defaultPreprocessorEnv(
  target: 'chromium' | 'firefox',
  flavour: EngineFlavour,
): PreprocessorEnv {
  return {
    ext_ublock: true,
    ext_ubol: flavour === 'dnr',
    env_chromium: target === 'chromium',
    env_firefox: target === 'firefox',
    env_mv3: flavour === 'dnr',
    env_mobile: false,
    env_safari: false,
    env_edge: false,
    cap_html_filtering: target === 'firefox' && flavour === 'webrequest',
    cap_user_stylesheet: true,
    cap_ipaddress: false,
    false: false,
    true: true,
  };
}

/** Returns null for a malformed expression. */
export function evaluateCondition(expr: string, env: PreprocessorEnv): boolean | null {
  const tokens = expr.match(/\s*(&&|\|\||!|\(|\)|[A-Za-z0-9_]+|\S)/g)?.map((t) => t.trim()) ?? [];
  let pos = 0;
  let bad = false;

  const primary = (): boolean => {
    const t = tokens[pos++];
    if (t === '!') return !primary();
    if (t === '(') {
      const v = or();
      if (tokens[pos++] !== ')') bad = true;
      return v;
    }
    if (t !== undefined && /^[A-Za-z0-9_]+$/.test(t)) return Object.hasOwn(env, t) ? env[t] === true : false;
    bad = true;
    return false;
  };
  const and = (): boolean => {
    let v = primary();
    while (tokens[pos] === '&&') {
      pos++;
      const r = primary();
      v = v && r;
    }
    return v;
  };
  const or = (): boolean => {
    let v = and();
    while (tokens[pos] === '||') {
      pos++;
      const r = and();
      v = v || r;
    }
    return v;
  };

  if (tokens.length === 0) return null;
  const value = or();
  return bad || pos !== tokens.length ? null : value;
}
