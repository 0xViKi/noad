# ADR-0011: Relicense NoAd under GPL-3.0-or-later

- Status: Accepted (product owner, 2026-12-15). Supersedes [ADR-0001](0001-licence-apache-2.md).
- Context: the product goal is uBlock Origin-level blocking. The largest quality gap for a clean-room implementation is scriptlet and redirect-resource compatibility: uBlock and AdGuard lists call about 100 named scriptlets, and a rule whose scriptlet is missing does nothing. uBlock Origin, AdGuard Scriptlets and AdGuard tsurlfilter are GPL-3.0. Under Apache-2.0 we could not reuse them.
- Decision: NoAd is licensed **GPL-3.0-or-later**.
  - `LICENSE` holds the current FSF GPLv3 text (verified word-for-word against the copies shipped by AdGuard Scriptlets and uBlock Origin; they differ only in placeholder and URL formatting).
  - Every `package.json` declares `GPL-3.0-or-later`.
- What this allows:
  - Reusing uBlock Origin's and AdGuard's scriptlets and redirect resources, with attribution and their copyright notices kept (planned for Phase 5).
  - Consulting and adapting their code for edge-case filter semantics.
- What stays the same:
  - We keep our own engine (ADR-0003), because explanations, rule attribution and the precedence model are product features.
  - No code is fetched at runtime: reused scriptlets are bundled at build time and reviewed like our own code.
- Dependency compatibility:
  - MIT, ISC and Apache-2.0 dependencies (React, Readability, valibot, uPlot, Playwright…) can be combined into a GPLv3 work.
  - MPL-2.0 (`tldts` PSL data, `web-ext` dev tool, Ghostery oracle) is GPL-compatible under MPL-2.0 §3.3.
- Consequence: anyone who distributes a modified NoAd must provide its source under the GPL. Personal use carries no obligations.
- Attribution: reused third-party files keep their original headers and are listed in `THIRD_PARTY_NOTICES.md` (created with the first reused file).
