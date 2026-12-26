# Security

## Reporting a vulnerability

Please report security problems privately through GitHub: on the repository page, open
**Security → Report a vulnerability** (GitHub's private vulnerability reporting). Do not open a
public issue for a vulnerability.

Include the NoAd version, the browser and its version, the build (Chromium Standard, Chromium Full
or Firefox), and the steps or the file (list, backup, page) that shows the problem. You will get an
answer when the report has been read; fixes go into a new release and the changelog names the
problem once the release is out.

## Supported versions

| Version | Supported |
|---|---|
| 1.0.x | yes |
| < 1.0 | no (development builds) |

## Security model

NoAd treats everything that comes from outside as untrusted data: web pages, filter lists, threat
feeds, imported files and other extensions. The full model is in
[ARCHITECTURE §4](docs/ARCHITECTURE.md#4-runtime-contexts-and-trust-boundaries).

### Trust boundaries

- **Only the background changes settings.** Every message is checked against a strict schema, and
  the sender's kind is decided from browser-provided fields only (`sender.id`, `sender.url`, the
  tab), never from the message.
- **Content scripts are treated as possibly compromised.** They can call 5 read-only, page-scoped
  methods. They cannot save rules or change settings.
- **The page tools (Banish, Snooze)** run in the page's isolated world with a one-time token. Banish
  can call only `picker.save` and `picker.undo`, Snooze only `zapper.zap` and `zapper.undo`, and the
  background checks the token, the tab's site and the filter.
- **Other extensions and web pages** cannot message NoAd (no `externally_connectable`; messages
  from another extension id are refused).

### Lists and imports are data, never code

- There is no `eval`, `new Function`, remote script, or HTML-string DOM sink in NoAd's code. CSP for
  extension pages: `script-src 'self'; object-src 'self'`.
- Scriptlets are named references to the packaged library (uBlock Origin's, vendored and
  hash-checked). `trusted-*` scriptlets and trusted redirect resources are refused for lists you
  add and for your own rules. AdGuard `#%#` JavaScript rules are not supported.
- Cosmetic rules that could leave their CSS rule or load a resource (`url()`, `@import`,
  `expression()`, comments, braces) are dropped.
- List downloads: https only (http only on loopback), size and content checks, held versions and
  rollback (ARCHITECTURE §8). Lists on hosts not declared in the manifest need your permission.
- Backups and settings files are validated against the full settings schema before anything
  changes; a restore point is kept, and an import shows a preview first.

### Security warnings are heuristics

The site security report and download checks use local heuristics. Each finding has a confidence
level and the evidence it is based on. NoAd is not an antivirus and does not claim that a site
with no findings is safe. The heuristics are tested against a corpus of 664 legitimate host names
(no medium or high findings allowed).

### Chromium Full signing key

The Chromium Full package is signed with a private key that fixes its extension id. The key is
never committed (`keys/` and `*.pem` are ignored). The release workflow reads it from the
`NOAD_FULL_KEY_PEM` secret and deletes the file after use. The package check refuses any package
that contains a `.pem`, `.key` or `.env` file.

### Local API

NoAd 1.0 has no local API and no native-messaging host. A local API is planned after v1
(ADR-0008); it will need its own security review.

## Security testing

| What | Where |
|---|---|
| Message boundaries: every RPC method against every sender kind, malformed envelopes, strict parameters, prototype pollution | `tests/security/message-boundaries.test.ts` |
| Hostile lists and imports: CSS escapes, list JavaScript, trusted scriptlets, redirect paths, pathological lines, hostile backups and settings files | `tests/security/malicious-input.test.ts`, `packages/filter-list-manager/src/hostile.test.ts` |
| Unsafe URLs, manifest least privilege, DOM-sink scan | `tests/security/surface.test.ts` |
| Reader view sanitizer (scripts, event handlers, SVG, frames, forms, oversized images) | `packages/reader-mode` tests |
| Parser fuzzing and regular-expression (ReDoS) guard | `packages/rule-parser/src/fuzz.test.ts`, `scripts/check-regexes.ts` |
| Web pages cannot message the extension or frame the picker by address | `tests/browser/smoke.chromium.spec.ts`, `tests/browser/picker.chromium.spec.ts` |
| Dependency vulnerabilities | `pnpm audit --prod --audit-level high` in CI and in the release workflow |

## Dependencies

NoAd ships few runtime dependencies (React, valibot, tldts, Readability, CodeMirror and their
packages, and three font families). Each is listed with its licence in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md),
and a test checks that every shipped package is listed.
