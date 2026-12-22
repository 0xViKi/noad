/**
 * Bundled Reader view fonts. The font scripts (`reader-fonts/<name>.js`)
 * leave base64 bytes on `globalThis.__noadReaderFonts` in the isolated
 * world; this module turns them into `FontFace` objects from memory and adds
 * them to the document's font set while Reader view is open. Binary sources
 * are not fetched, so the page's CSP does not block them and nothing is
 * requested from the network or the extension package.
 */
import type { ReaderFontFile } from '@noad/shared-types';

export interface FontEntry {
  family: string;
  style: string;
  weight: string;
  range: string;
  data: string;
}
type FontStore = Partial<Record<ReaderFontFile, FontEntry[]>>;

const store = (): FontStore => ((globalThis as { __noadReaderFonts?: FontStore }).__noadReaderFonts ??= {});

function bytes(base64: string): ArrayBuffer {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

export class ReaderFonts {
  readonly #doc: Document;
  readonly #request: (names: ReaderFontFile[]) => Promise<void>;
  readonly #faces = new Map<ReaderFontFile, FontFace[]>();
  readonly #pending = new Map<ReaderFontFile, Promise<void>>();
  #closed = false;

  /** `request` asks the background to inject the font scripts that are not here yet. */
  constructor(doc: Document, request: (names: ReaderFontFile[]) => Promise<void>) {
    this.#doc = doc;
    this.#request = request;
  }

  /** Font scripts already in this world. */
  static present(): ReaderFontFile[] {
    return Object.keys(store()) as ReaderFontFile[];
  }

  /** Adds the families (fetching their scripts first when needed). Failures leave the fallback fonts. */
  async ensure(names: readonly ReaderFontFile[]): Promise<void> {
    const todo = names.filter((n) => !this.#faces.has(n));
    const missing = todo.filter((n) => !store()[n] && !this.#pending.has(n));
    if (missing.length > 0) {
      const p = this.#request(missing).catch(() => undefined);
      for (const n of missing) this.#pending.set(n, p);
    }
    await Promise.all(todo.map((n) => this.#pending.get(n) ?? Promise.resolve()));
    for (const n of todo) {
      this.#pending.delete(n);
      if (!this.#faces.has(n)) this.#add(n);
    }
  }

  #add(name: ReaderFontFile): void {
    const entries = store()[name];
    if (!entries || this.#closed) return;
    const win = this.#doc.defaultView as (Window & { FontFace?: typeof FontFace }) | null;
    const Ctor = win?.FontFace ?? globalThis.FontFace;
    if (typeof Ctor !== 'function' || !this.#doc.fonts) return;
    const faces: FontFace[] = [];
    for (const e of entries) {
      try {
        const face = new Ctor(e.family, bytes(e.data), {
          style: e.style,
          weight: e.weight,
          unicodeRange: e.range,
        });
        this.#doc.fonts.add(face);
        faces.push(face);
      } catch {
        // A browser that cannot take this face: the fallback stack applies.
      }
    }
    this.#faces.set(name, faces);
  }

  /** Families added to the document (tests and diagnostics). */
  loaded(): ReaderFontFile[] {
    return [...this.#faces.keys()];
  }

  /** Removes every face from the document (Reader view closed). The bytes stay for the next open. */
  dispose(): void {
    this.#closed = true;
    for (const faces of this.#faces.values()) for (const f of faces) this.#doc.fonts?.delete(f);
    this.#faces.clear();
  }
}
