/**
 * A small "skeleton" function in the spirit of Unicode TS #39: it maps characters that look
 * like Latin letters to those letters. It covers the characters that phishing kits use
 * (Cyrillic, Greek, Latin with marks, digit swaps). It is not the full confusables table.
 */

const CHAR_MAP: Readonly<Record<string, string>> = {
  // Cyrillic
  а: 'a',
  в: 'b',
  е: 'e',
  ё: 'e',
  з: '3',
  і: 'i',
  ї: 'i',
  ј: 'j',
  к: 'k',
  м: 'm',
  н: 'h',
  о: 'o',
  п: 'n',
  р: 'p',
  с: 'c',
  т: 't',
  у: 'y',
  х: 'x',
  ѕ: 's',
  ԁ: 'd',
  ԛ: 'q',
  ԝ: 'w',
  һ: 'h',
  ӏ: 'l',
  ү: 'y',
  ғ: 'f',
  ɡ: 'g',
  ᴠ: 'v',
  ь: 'b',
  // Greek
  α: 'a',
  β: 'b',
  γ: 'y',
  ε: 'e',
  η: 'n',
  ι: 'i',
  κ: 'k',
  ν: 'v',
  ο: 'o',
  ρ: 'p',
  τ: 't',
  υ: 'u',
  χ: 'x',
  ω: 'w',
  ϲ: 'c',
  ϳ: 'j',
  λ: 'l',
  // Latin letters without a decomposition
  ı: 'i',
  ł: 'l',
  ø: 'o',
  đ: 'd',
  ħ: 'h',
  ŀ: 'l',
  ƅ: 'b',
  ɑ: 'a',
  ɩ: 'i',
  ꞁ: 'l',
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  þ: 'p',
  // Digits and ASCII lookalikes
  '0': 'o',
  '1': 'l',
  '|': 'l',
};

/** Letter pairs that read as one letter in many fonts. */
const SEQUENCES: readonly (readonly [RegExp, string])[] = [
  [/rn/g, 'm'],
  [/vv/g, 'w'],
  [/cl/g, 'd'],
];

const COMBINING = /\p{M}/gu;

/** Lower-case Latin "look" of a label: `pаypаl` (Cyrillic а) → `paypal`, `paypa1` → `paypal`. */
export function skeleton(label: string): string {
  const base = label.toLowerCase().normalize('NFD').replace(COMBINING, '');
  let out = '';
  for (const ch of base) out += CHAR_MAP[ch] ?? ch;
  for (const [re, to] of SEQUENCES) out = out.replace(re, to);
  return out;
}

/**
 * Non-Latin letters that look like lower-case Latin letters in common fonts. Letters that only
 * look like small capitals (Cyrillic в, к, м, н, т) are left out, so ordinary Russian words
 * do not match.
 */
const STRICT_LOOKALIKES = new Set([...'аеёіјорсухѕԁԛԝһӏүαειλνορυχϲϳ']);

/** True when every letter of the label is a non-Latin letter that looks Latin ("whole-script confusable"). */
export function allConfusable(label: string): boolean {
  let letters = 0;
  for (const ch of label.toLowerCase()) {
    if (/[\p{Script=Common}\p{Script=Inherited}]/u.test(ch)) continue;
    letters++;
    if (!STRICT_LOOKALIKES.has(ch)) return false;
  }
  return letters > 0;
}
