/**
 * Firefox `webRequest.filterResponseData` for HTML filtering: buffers an HTML
 * document, lets a transform rewrite it, and writes the result. Text that is
 * not valid in its charset, documents over the size cap and failures pass
 * through unchanged; the page always loads.
 *
 * Charsets: UTF-8 (declared, or undeclared and valid UTF-8) is filtered in
 * place; an unchanged document keeps its original bytes. A document declared
 * in another charset the browser can decode is decoded with it and written as
 * UTF-8, and its Content-Type header says so (the header is rewritten before
 * the body arrives). Undeclared non-UTF-8 documents pass through.
 */

/** Firefox's StreamFilter. */
export interface StreamFilter {
  ondata: ((e: { data: ArrayBuffer }) => void) | null;
  onstop: (() => void) | null;
  onerror: (() => void) | null;
  write(data: ArrayBuffer | Uint8Array): void;
  close(): void;
  disconnect(): void;
}

/** A transform of a whole document's text: the new text, or null to keep it. */
export type HtmlTransform = (html: string) => string | null;

/** Larger documents pass through unfiltered. */
export const MAX_FILTERED_DOCUMENT = 16 * 1024 * 1024;

type Header = { name: string; value?: string };

/** `text/html; charset=...`: the MIME type and the charset label (lower case), if any. */
export function parseContentType(value: string | undefined): { mime: string; charset: string | null } {
  if (value === undefined) return { mime: '', charset: null };
  const [mime = '', ...params] = value.split(';');
  let charset: string | null = null;
  for (const p of params) {
    const m = /^\s*charset\s*=\s*"?([^";\s]+)"?\s*$/i.exec(p);
    if (m) charset = (m[1] as string).toLowerCase();
  }
  return { mime: mime.trim().toLowerCase(), charset };
}

const UTF8 = new Set(['utf-8', 'utf8', 'unicode-1-1-utf-8']);

/** A decoder for `label`, or null when the browser does not know it. */
function decoderFor(label: string): TextDecoder | null {
  try {
    return new TextDecoder(label);
  } catch {
    return null;
  }
}

export interface HtmlFilterPlan {
  /** Headers to return from onHeadersReceived (charset rewritten), or null to leave them. */
  headers: Header[] | null;
  /** Attaches the filter to the response; call before returning from onHeadersReceived. */
  attach(filter: StreamFilter): void;
}

/**
 * How to filter a document with these response headers, or null when it is
 * not HTML or its charset is unknown.
 */
export function planHtmlFilter(
  responseHeaders: readonly Header[] | undefined,
  transform: HtmlTransform,
  onError?: (e: unknown) => void,
  maxBytes = MAX_FILTERED_DOCUMENT,
): HtmlFilterPlan | null {
  const headers = responseHeaders ?? [];
  const ctIndex = headers.findIndex((h) => h.name.toLowerCase() === 'content-type');
  const { mime, charset } = parseContentType(headers[ctIndex]?.value);
  if (mime !== 'text/html') return null;
  const utf8 = charset === null || UTF8.has(charset);
  const legacy = utf8 ? null : decoderFor(charset);
  if (!utf8 && legacy === null) return null;

  let newHeaders: Header[] | null = null;
  if (!utf8) {
    newHeaders = headers.map((h, i) =>
      i === ctIndex ? { name: h.name, value: 'text/html; charset=utf-8' } : h,
    );
  }
  const encoder = new TextEncoder();

  return {
    headers: newHeaders,
    attach(filter: StreamFilter): void {
      const chunks: Uint8Array[] = [];
      let size = 0;
      /** Past the size cap: bytes go straight out (re-encoded for a legacy charset). */
      let passing = false;
      const streamDecoder = legacy === null ? null : decoderFor(charset as string);
      const out = (bytes: Uint8Array): void => {
        if (streamDecoder === null) filter.write(bytes);
        else filter.write(encoder.encode(streamDecoder.decode(bytes, { stream: true })));
      };
      filter.ondata = (e) => {
        const bytes = new Uint8Array(e.data);
        if (passing) {
          out(bytes);
          return;
        }
        chunks.push(bytes);
        size += bytes.byteLength;
        if (size > maxBytes) {
          passing = true;
          for (const c of chunks.splice(0)) out(c);
        }
      };
      filter.onstop = () => {
        try {
          if (passing) {
            if (streamDecoder !== null) filter.write(encoder.encode(streamDecoder.decode()));
            return;
          }
          const all = new Uint8Array(size);
          let at = 0;
          for (const c of chunks) {
            all.set(c, at);
            at += c.byteLength;
          }
          let text: string | null;
          if (legacy !== null) {
            text = legacy.decode(all);
          } else {
            try {
              text = new TextDecoder('utf-8', { fatal: true }).decode(all);
            } catch {
              text = null; // not UTF-8 after all: leave it alone
            }
          }
          let result: string | null = null;
          if (text !== null) {
            try {
              result = transform(text);
            } catch (err) {
              onError?.(err);
            }
          }
          if (result !== null) filter.write(encoder.encode(result));
          else if (legacy !== null && text !== null) filter.write(encoder.encode(text));
          else filter.write(all);
        } finally {
          filter.close();
        }
      };
      filter.onerror = () => {
        try {
          filter.disconnect();
        } catch {
          // already gone
        }
      };
    },
  };
}
