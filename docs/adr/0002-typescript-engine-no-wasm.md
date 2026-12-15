# ADR-0002: TypeScript engine; no Rust/WASM in v1

- Status: Accepted
- Decision: Write the engine in strict TypeScript. Evaluate Rust/WASM only if Phase 3 benchmarks miss the budgets in ARCHITECTURE §10 and profiling shows that the hotspot would benefit.
- Consequences: Simpler debugging and one language for the extension and the CLI. No `wasm-unsafe-eval` in the CSP.
