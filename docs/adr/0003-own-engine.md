# ADR-0003: Own engine, with Ghostery and AGTree as test oracles

- Status: Accepted (product owner)
- Decision: Build our own parser, IR, compiler and matcher. `@ghostery/adblocker` (MPL-2.0) and `@adguard/agtree` (MIT) are devDependencies, used for differential tests over real lists and for benchmarks.
- Rationale: Full control over explanations, rule attribution, the precedence model and diagnostics, which are core product features.
- Consequences: The largest single engineering effort. Phase 3 has hard exit criteria before UI work.
