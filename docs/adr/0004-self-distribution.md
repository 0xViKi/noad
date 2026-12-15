# ADR-0004: Self-distribution, personal use first, store-compatible code

- Status: Accepted (product owner, updated 2026-12-15)
- Decision: No store listings and no signing accounts in v1. The primary audience is personal use.
  - **Chromium** (Chrome, Edge, Brave, Opera, Vivaldi): load the unpacked build from `dist/chromium` in Developer Mode. Unpacked installs also receive `onRuleMatchedDebug`, which gives the logger exact rule attribution.
  - **Firefox**: no AMO account, so builds are unsigned. Two supported ways to run them:
    1. *Temporary add-on* via `about:debugging`, in any Firefox. It is removed on restart.
    2. *Permanent install* on Firefox Developer Edition, Nightly or ESR with `xpinstall.signatures.required = false`. Release Firefox does not allow this.
  - If the project gains users later, AMO **unlisted** signing (free, no public listing) can be added to CI without code changes.
- Consequences: no store-review constraints, but the code still avoids remote code entirely so a listing remains possible. The optional managed Chromium build (`webRequestBlocking` via enterprise policy) stays **post-v1**, because for personal use the unpacked build already gives exact attribution.
