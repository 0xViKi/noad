/**
 * Reader view fonts (bundled, OFL-1.1). Each family becomes one script,
 * `reader-fonts/<name>.js`, that the background injects into the page's
 * isolated world only when Reader view needs it. The script stores the
 * font bytes (base64) on `globalThis.__noadReaderFonts`; Reader view turns
 * them into `FontFace` objects from memory, so the page's CSP does not apply
 * and no font file is web-accessible. Latin and Latin Extended only; other
 * scripts fall back to the system fonts named after each family.
 */
import { readFileSync } from 'node:fs';

export interface ReaderFontSpec {
  /** File name and the name Reader view asks for. */
  name: 'serif' | 'sans' | 'mono' | 'display';
  pkg: string;
  /** Font family inside Reader view (prefixed, so it cannot meet a page font). */
  family: string;
  /** The fontsource CSS files to read (upright, and italic where the font has one). */
  css: string[];
}

export const READER_FONT_SPECS: ReaderFontSpec[] = [
  {
    name: 'serif',
    pkg: '@fontsource-variable/literata',
    family: 'NoAd Literata',
    css: ['wght.css', 'wght-italic.css'],
  },
  {
    name: 'sans',
    pkg: '@fontsource-variable/atkinson-hyperlegible-next',
    family: 'NoAd Atkinson',
    css: ['wght.css', 'wght-italic.css'],
  },
  {
    name: 'mono',
    pkg: '@fontsource-variable/jetbrains-mono',
    family: 'NoAd JetBrains Mono',
    css: ['wght.css', 'wght-italic.css'],
  },
  {
    name: 'display',
    pkg: '@fontsource-variable/space-grotesk',
    family: 'NoAd Space Grotesk',
    css: ['wght.css'],
  },
];

const SUBSETS = /-(latin|latin-ext)-wght-(normal|italic)\.woff2$/;

/** One `@font-face` block of a fontsource CSS file. */
interface Face {
  style: string;
  weight: string;
  range: string;
  file: string;
}

export function parseFaces(css: string): Face[] {
  const faces: Face[] = [];
  for (const block of css.split('@font-face').slice(1)) {
    const style = /font-style:\s*([a-z]+)/.exec(block)?.[1];
    const weight = /font-weight:\s*([0-9 ]+);/.exec(block)?.[1]?.trim();
    const file = /url\(\.\/files\/([^)]+\.woff2)\)/.exec(block)?.[1];
    const range = /unicode-range:\s*([^;]+);/.exec(block)?.[1]?.trim();
    if (style && weight && file && range && SUBSETS.test(file)) faces.push({ style, weight, range, file });
  }
  return faces;
}

/** The script text for one family. Deterministic: the same files give the same bytes. */
export function readerFontScript(spec: ReaderFontSpec, pkgDir: string): { js: string; bytes: number } {
  let bytes = 0;
  const faces = spec.css.flatMap((c) => parseFaces(readFileSync(`${pkgDir}/${c}`, 'utf8')));
  if (faces.length === 0) throw new Error(`no Latin faces found for ${spec.pkg}`);
  const entries = faces.map((f) => {
    const data = readFileSync(`${pkgDir}/files/${f.file}`);
    bytes += data.length;
    return {
      family: spec.family,
      style: f.style,
      weight: f.weight,
      range: f.range,
      data: data.toString('base64'),
    };
  });
  const js =
    `(()=>{const g=globalThis,f=g.__noadReaderFonts||(g.__noadReaderFonts={});` +
    `f[${JSON.stringify(spec.name)}]=${JSON.stringify(entries)};})();\n`;
  return { js, bytes };
}
