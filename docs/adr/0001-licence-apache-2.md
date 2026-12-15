# ADR-0001: Keep Apache-2.0; clean-room implementation

- Status: **Superseded** by [ADR-0011](0011-relicense-gpl-3.md) (2026-12-15)
- Context: The repository ships Apache-2.0. uBlock Origin, AdGuard tsurlfilter/scriptlets and eyeo's engine are GPL-3.0.
- Decision: Keep Apache-2.0. Implement the engine, scriptlets and redirect resources clean-room from public syntax documentation. Do not copy GPL code or assets. Filter lists are third-party data with their own licences. They are bundled only where redistribution is permitted, with notices.
- Consequences: More implementation work for scriptlets and resources. Permissive downstream reuse. GPL libraries are excluded even as runtime dependencies; MPL and MIT dev-only oracles are fine.
