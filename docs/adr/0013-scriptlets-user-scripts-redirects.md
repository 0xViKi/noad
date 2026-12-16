# ADR-0013: Scriptlets and redirect resources from uBlock Origin; user scripts for early injection

- Status: Accepted (product owner, 2026-12-16). Builds on [ADR-0011](0011-relicense-gpl-3.md) (GPL-3.0 allows reusing uBO's code).
- Context:
  - Filter lists depend on uBO's scriptlets (`##+js(...)`) and redirect resources (`$redirect=noop.js`). Rewriting them would be slow, and lists rely on their exact behaviour.
  - A scriptlet must run **before the page's own scripts**: anti-adblock checks often sit in the first inline `<script>`. On Chromium, `scripting.executeScript` from `webNavigation.onCommitted` does not guarantee this. In NoAd's own browser test it lost to a page's first inline script on every load.
  - The only way to run code chosen at runtime (rules from updated or custom lists) at document start is the `userScripts` API. Chromium exposes it only after the user turns on "Allow User Scripts" for the extension (Chrome 138+; Developer Mode before that). Firefox (136+) offers it as an optional permission.
  - Chromium applies a DNR `redirect` only when the extension has host access to the request. It then **does not fall back** to a lower-priority block: the request goes through. This was measured in NoAd's browser test: a redirect rule at priority 1100 and a block at 1000 on the same condition, without host access, let the request load.

## Decision

### Source

uBO's scriptlets and redirect resources are vendored unmodified from a pinned release (1.77.4) into `vendor/ublock/`:

- `ublock.lock.json` records a SHA-256 for every file.
- The build refuses a file whose hash differs.
- `pnpm ubo:update [tag]` refreshes the vendored files on purpose; nothing is downloaded at build time.
- The files are credited in THIRD_PARTY_NOTICES.

Generated files:

- One file per scriptlet, `scriptlets/<name>.js`. It holds uBO's function and its dependencies, and registers the function under a per-build random key and the scriptlet's name.
- Redirect and resource files in `war/`, web-accessible. Chromium serves them at a per-session address (`use_dynamic_url`).

### Trust and safety

- Trusted scriptlets and resources (uBO's `trusted-*`) are allowed only for uBO's own catalogue lists, as in uBO.
- Lists reference scriptlets by name with string arguments. No list text is ever executed.

### Early injection

1. **User scripts, when allowed.** For each scriptlet, NoAd registers:
   - the packaged file;
   - a dispatcher holding that scriptlet's rules;

   matching only the sites those rules name, at `document_start`, in the MAIN world, in all frames, with paused sites excluded.
   - Large tables are split into shards by the host's last two labels, so a page loads one shard; the biggest is about 49 KB.
   - The dispatcher applies uBO's domain semantics (includes, `~` excludes, exceptions, `#@#+js()`). It also skips frames inside paused sites.
   - Registrations are rebuilt when the lists or paused sites change.
2. **Commit-time injection otherwise**, and for what user scripts cannot express:
   - entity rules (`example.*`) and scriptlets with entity-scoped exceptions, since match patterns cannot name `example.*`;
   - resource-file scriptlets (`nofab.js`).

   The background works out which calls the user scripts already ran for the frame, so none runs twice.
3. Onboarding and the capability report state whether user scripts are allowed, and explain how to allow them:
   - Chromium: a button opens NoAd's details page, where the switch is;
   - Firefox: a button requests the permission.

### Redirects on Chromium Standard

- The compiler emits redirects apart from each list's rules. In the list's own ruleset, each redirect becomes a **block**.
- The redirects go into a second ruleset per list, `<list>-redirects`. These are enabled only while NoAd has all-sites access, and re-evaluated when permissions change.
- A list updated at runtime replaces its redirect ruleset with its new redirects as dynamic rules (again only with all-sites access).
- The webRequest engine (Firefox, Chromium Full) redirects to the same files, and blocks when a resource is unknown or not allowed for the list.

## Consequences

- With all-sites access and user scripts allowed, scriptlets behave as in uBO, and redirects serve uBO's stand-ins.
- Without user scripts, scriptlets still run, but can be too late for a page's first scripts. NoAd says so where the user can see it, instead of implying full coverage.
- Without all-sites access on Chromium Standard, `$redirect` rules block the request, the safe failure.
- New permissions:
  - `webNavigation` (commit-time injection);
  - `userScripts` (Chromium: required, inert until the user allows it; Firefox: optional).

  Both are justified in PERMISSIONS.md.
