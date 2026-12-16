# @noad/cosmetic-engine

Cosmetic rule bundles, per-page lookup, the generic surveyor and procedural evaluation.

| File | Purpose |
|---|---|
| `css.ts` | Stylesheet safety for untrusted selectors and declarations (no escaping a rule, no `url()` or `@import`); low-generic keys |
| `procedural.ts` | Parser for `:has-text`, `:upward`, `:matches-css`, `:xpath` & co. into JSON the content script runs; unsupported operators are refused with a reason |
| `bundle.ts` | One list's cosmetic rules → bundle (low/high generic, domain-scoped entries, exceptions, `$elemhide`-family exemptions) |
| `compile-list.ts` | Parse a list for a build target and compile its bundle (build time and in the background) |
| `cosmetic-index.ts` | All enabled lists merged; `page()` and `generic()` lookups with cross-list exceptions |
| `content/` | DOM side (content script): procedural evaluator, surveyor, one throttled `MutationObserver` per frame |

Status: implemented in Phase 5.1. See [`docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md) §6.
