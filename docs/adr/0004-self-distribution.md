# ADR-0004: Self-distribution, store-compatible code

- Status: Accepted (product owner)
- Decision: No public store listings in v1.
  - Chromium: unpacked builds, plus an enterprise-policy package with an update manifest.
  - Firefox: AMO **unlisted** signing with a self-hosted `.xpi` and `update_url`.
- Consequences: Firefox release requires signing, so CI needs AMO API credentials. Chromium users on Windows or macOS need Developer Mode or policy. We still avoid remote code entirely, so a listing stays possible. Unpacked Chromium gets `onRuleMatchedDebug` for exact logger attribution. Policy installs may use `webRequestBlocking` (optional managed build).
