/** Unicode script checks for hostname labels. */

export type Script =
  'Latin' | 'Cyrillic' | 'Greek' | 'Han' | 'Hiragana' | 'Katakana' | 'Hangul' | 'Bopomofo' | 'Other';

const SCRIPT_TESTS: readonly (readonly [Script, RegExp])[] = [
  ['Latin', /\p{Script=Latin}/u],
  ['Cyrillic', /\p{Script=Cyrillic}/u],
  ['Greek', /\p{Script=Greek}/u],
  ['Han', /\p{Script=Han}/u],
  ['Hiragana', /\p{Script=Hiragana}/u],
  ['Katakana', /\p{Script=Katakana}/u],
  ['Hangul', /\p{Script=Hangul}/u],
  ['Bopomofo', /\p{Script=Bopomofo}/u],
];
const NEUTRAL = /[\p{Script=Common}\p{Script=Inherited}]/u;

/** The scripts used in a label. Digits, hyphens and combining marks are neutral. */
export function labelScripts(label: string): Set<Script> {
  const scripts = new Set<Script>();
  for (const ch of label) {
    if (NEUTRAL.test(ch)) continue;
    const hit = SCRIPT_TESTS.find(([, re]) => re.test(ch));
    scripts.add(hit ? hit[0] : 'Other');
  }
  return scripts;
}

/** Script sets that are normal together (East Asian writing mixes Latin with these). */
const ALLOWED_MIXES: readonly ReadonlySet<Script>[] = [
  new Set<Script>(['Latin', 'Han', 'Hiragana', 'Katakana']),
  new Set<Script>(['Latin', 'Han', 'Bopomofo']),
  new Set<Script>(['Latin', 'Han', 'Hangul']),
];

/** True when a label mixes scripts in a way that a normal name does not (Latin + Cyrillic, for example). */
export function isSuspiciousMix(scripts: ReadonlySet<Script>): boolean {
  if (scripts.size < 2) return false;
  return !ALLOWED_MIXES.some((allowed) => [...scripts].every((s) => allowed.has(s)));
}
