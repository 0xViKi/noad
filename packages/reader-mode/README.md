# @noad/reader-mode

Reader view: article extraction (Mozilla Readability 0.6, Apache-2.0, plus NoAd's layers) and the reversible overlay. Design: [ADR-0006](../../docs/adr/0006-reader-mode-readability-hybrid.md), [ARCHITECTURE §11](../../docs/ARCHITECTURE.md).

| Module | What it does |
|---|---|
| `prune.ts` | `prunedClone(doc, isHidden)`: a copy of the page without hidden elements, page chrome and in-text ad slots. `cssHidden(window)` is the browser's hidden check. |
| `metadata.ts` | `pageMetadata(doc)`: title, byline, site name, date, language from JSON-LD, OpenGraph, `<meta>`, `rel=author` and `<time>`. |
| `extract.ts` | `extractArticle(doc, options)`: Readability on the pruned clone (or a per-site selector), metadata, lead image, failure reasons (`not-article`, `too-short`, `mostly-links`, `bad-selector`). `probablyReaderable` gates auto-activation. |
| `sanitize.ts` | `sanitizeInto(source, target, base)`: rebuilds the content from an allowlist with `createElement`; `safeUrl` allows http(s), `mailto:`, `#` and small raster `data:` images. |
| `overlay.ts`, `styles.ts` | `openOverlay(doc, article, options)`: closed shadow root, top-layer popover, `inert` body, themes, typography, width, images, progress, keys; `close()` restores the page. `showNotice` shows why a page did not open. |

The extension's page script is `apps/extension/src/reader/index.ts` (built as `reader.js`); the background side is `packages/core/src/reader.ts`.

Tests: unit tests for each module and the extraction corpus (`src/corpus.test.ts`, thresholds in [`docs/TESTING.md`](../../docs/TESTING.md)).
