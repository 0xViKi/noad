# Project Status

_Last updated: 2026-12-15. Current phase: **1, Research and Architecture (complete, awaiting review)**._

## Completed (verified)

| Item | Verification |
|---|---|
| Architecture document with component, trust-boundary, pipeline and data-flow diagrams | Reviewed against the brief; diagrams are Mermaid |
| Browser capability matrix | DNR limits checked against `@types/chrome` 0.3.10; Firefox-only APIs checked against `@types/firefox-webext-browser` 143. Items marked ⚑ still need a runtime probe (Phase 2). |
| Feature implementation matrix (56 features) | Desk review |
| Risk register (18 risks) | Desk review |
| Library and licence evaluation | npm registry licence metadata |
| ADRs 0001–0009 recording the product owner's decisions | |
| Monorepo skeleton (workspace, strict tsconfig base, package manifests) | Directory and manifest files only; **no code, nothing builds yet** |

## In progress

None.

## Partially implemented

None.

## Not started

Everything in Phases 2–10 (see `docs/IMPLEMENTATION_PLAN.md`). In particular: **no filtering, no UI, no installable extension exist yet.**

## Unsupported / deferred (by decision or platform limit)

| Feature | Reason |
|---|---|
| Newly-registered-domain warnings | No reliable local data source; unsupported unless a suitable feed is added |
| HTML filtering on Chromium | No response-body API in MV3 |
| CNAME uncloaking on Chromium | No DNS API |
| `$popup` on Chromium | Not expressible in DNR |
| Changing system or browser DNS | Out of scope by principle |
| Local API | Deferred to post-v1 (ADR-0008) |
| Store listings | Self-distribution in v1 (ADR-0004) |

## Known limitations (design-level)

- Chromium runtime list updates are bound by the DNR dynamic-rule budget (30,000 rules; 5,000 unsafe; 1,000 regex).
- Chromium rule attribution in the logger is exact only for unpacked installs (`onRuleMatchedDebug`). Elsewhere it is inferred and labelled as such.
- Dynamic scriptlets on Chromium need the user's "Allow User Scripts" toggle.

## Open bugs

None (no code).

## Test coverage

None yet. Test strategy is in `docs/IMPLEMENTATION_PLAN.md`.

## Browser compatibility results

Not tested yet.

## Performance results

Not measured yet. Budgets are in `docs/ARCHITECTURE.md` §10.

## Open questions for the product owner

1. Minimum browser versions: proposed Chromium 128+ and Firefox 128 ESR+.
2. Do you have, or will you create, an AMO developer account for unlisted Firefox signing? CI needs API credentials as repository secrets.
3. Should a "managed Chromium" build (policy-installed, full engine via `webRequestBlocking`) stay post-v1, or move earlier?
