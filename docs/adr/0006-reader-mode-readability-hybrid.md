# ADR-0006: Reader Mode = Mozilla Readability + noad layers

- Status: Accepted (product owner asked for the fastest and most memory-efficient option)
- Effort comparison: a from-scratch extractor that matches Readability's quality would take an estimated 3–5 extra engineer-weeks, plus an ongoing corpus. Readability is battle-tested (Firefox Reader View) and Apache-2.0.
- Decision: Use Readability as the core.
  - Efficiency layers: on-demand injection only, a pre-pruned clone (cosmetic-hidden and chrome elements stripped before extraction), the clone released after use, and `isProbablyReaderable` gating for auto-activation.
  - Quality layers: JSON-LD/OpenGraph metadata, tables, per-site overrides, failure detection.
  - Rendering: a closed-shadow-root overlay. The original DOM is preserved (`inert` + one attribute) and restored without reload.
- Consequences: About 40 KB of extra code, but only loaded on activation. Extraction quality is measured against a fixture corpus in CI.
