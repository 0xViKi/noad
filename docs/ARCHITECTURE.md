# NoAd: Architecture

> How NoAd is built. It started as the design from before 1.0.0, and some parts keep that wording.
> [`PROJECT_STATUS.md`](../PROJECT_STATUS.md) says what is implemented and tested.

Related documents:

| Document | Purpose |
|---|---|
| [`BROWSER_COMPATIBILITY.md`](BROWSER_COMPATIBILITY.md) | Capability matrix per browser |
| [`adr/`](adr/) | Architecture decision records |

---

## 1. Goals and non-goals

**Goals**

1. A correct, explainable, deterministic filtering engine that is independent of browser APIs and shared by the extension, the CLI and the tests.
2. Enforcement through the strongest mechanism each browser allows: `declarativeNetRequest` (DNR) on Chromium and blocking `webRequest` on Firefox. Each mechanism's limits are surfaced honestly.
3. Local-first: no telemetry, no account, no backend. Network egress happens only for user-enabled list and feed downloads.
4. A filter-list manager that treats every list as untrusted input, with atomic activation and rollback.
5. A polished popup and dashboard that only display real, collected data.

**Non-goals (v1)**

- Store listing (Chrome Web Store, AMO public listing). Distribution is self-hosted. See [ADR-0004](adr/0004-self-distribution.md).
- Manifest V2 builds. Chromium has removed MV2.
- Replacing the OS or browser DNS resolver.
- A localhost control API. It is deferred to a post-v1 phase; the CLI ships in v1.
- Safari.

---

## 2. System context

```mermaid
flowchart LR
  user([User])
  subgraph Browser
    ext[NoAd extension]
    native[(Browser network stack<br/>DNR / webRequest)]
    pages[Web pages]
  end
  lists[(Filter-list hosts<br/>e.g. easylist.to, GitHub raw)]
  feeds[(Threat feeds<br/>e.g. URLhaus)]
  cli[NoAd CLI<br/>Node.js]
  files[(Local files:<br/>lists, backups)]

  user --> ext
  ext -- "compiles rules into" --> native
  native -- "filters requests of" --> pages
  ext -- "content scripts (cosmetic, picker, reader)" --> pages
  ext -- "HTTPS GET, only for enabled lists" --> lists
  ext -- "HTTPS GET, only for enabled feeds" --> feeds
  cli -- "reads/writes" --> files
  user -- "import/export" --> files
```

The only outbound connections the extension makes are downloads of enabled filter lists and threat feeds, and of the catalogue manifest if the user enables catalogue refresh. Each one is logged in *Activity History* with its URL and the reason.

---

## 3. Component architecture

```mermaid
flowchart TB
  subgraph apps
    direction TB
    subgraph EXT["apps/extension"]
      BG["background<br/>(Chromium: service worker,<br/>Firefox: event page)"]
      CS["content scripts<br/>cosmetic · picker · reader · audit"]
      POP["popup (React)"]
      BLK["blocked-page"]
      DASH["dashboard (React)"]
    end
    CLI["apps/cli (Node)"]
  end

  subgraph packages
    ST["shared-types"]
    RP["rule-parser"]
    FE["filter-engine"]
    RC["rule-compiler"]
    CE["cosmetic-engine"]
    SC["scriptlets"]
    FLM["filter-list-manager"]
    CAT["catalog"]
    SEC["security-engine"]
    RM["reader-mode"]
    STO["storage"]
    BA["browser-adapters"]
    CORE["core"]
    UI["ui-components"]
  end

  BG --> CORE
  CORE --> FLM & FE & RC & CE & SEC & STO & BA
  FLM --> RP & CAT & STO
  RC --> RP & FE
  FE --> RP
  CE --> RP & SC
  CS --> CE & RM & BA
  POP & DASH --> UI & BA
  CLI --> RP & FE & RC & FLM
  RP & FE & RC & CE & FLM & SEC & STO & BA & CORE --> ST
```

### 3.1 Package responsibilities

| Package | Responsibility | Browser APIs? |
|---|---|---|
| `shared-types` | IR types, message schemas, config schema, diagnostic codes. No logic. | No |
| `rule-parser` | Text to IR. Format detection (ABP/uBO/AdGuard, hosts, plain domains, JSON config). Per-line diagnostics. Never throws on bad input. | No |
| `filter-engine` | In-memory matcher: token index, hostname tables, precedence resolution, explanation traces. Binary snapshot (de)serialisation. Used by Firefox enforcement, the Chromium logger and stats attribution, the simulator and the CLI. | No |
| `rule-compiler` | IR to target artefacts: Chromium DNR rulesets (static and dynamic), engine snapshots, cosmetic bundles. Dedupe, `$badfilter`, optimisation, budget allocation, compile diagnostics. | No |
| `cosmetic-engine` | Cosmetic IR to per-hostname stylesheets, the generic selector index, procedural operators (run in the content script) and scriptlet invocation plans. | DOM only |
| `scriptlets` | uBlock Origin's scriptlets and redirect resources, vendored at a pinned release with a hash lock (ADR-0013); the catalogue, the injection protocol and the user-script builder. Lists can only reference them by name and pass string arguments. | DOM only |
| `filter-list-manager` | Subscriptions, the safe update pipeline, version retention, rollback, list intelligence (overlap, duplicates, staleness). | Via `storage` / `fetch` |
| `catalog` | Auditable JSON catalogue of known lists, with its schema and validation. Data only. | No |
| `security-engine` | Look-alike host names (confusable skeleton, scripts, brands), login-page, redirect-chain and download heuristics with a confidence level on every finding, and the privacy score (`docs/PRIVACY_SCORE.md`). Pure: it judges facts other contexts collect. Threat feeds are ordinary lists in `catalog`. | No |
| `reader-mode` | Article extraction (Mozilla Readability + our layers) and the reversible overlay renderer. | DOM only |
| `storage` | Typed repositories over `storage.local`, `storage.session` and IndexedDB. Schema versions, migrations, quotas, pruning. | Via adapters |
| `browser-adapters` | The **only** package that touches `chrome.*` or `browser.*`. Capability detection, permission handling, DNR and webRequest enforcement backends, messaging transport. | Yes |
| `core` | Background orchestration: settings, profiles, per-site policies, precedence configuration, stats aggregation, notifications policy, the RPC service layer. | Via adapters |
| `ui-components` | Design tokens, the theme (dark, light, system), seven accent colours, display fonts, panel shapes, the power button and accessible primitives shared by the popup and dashboard. | No |

### 3.2 Site security report (Phase 6)

Facts are collected where they are visible and judged in one place. The top frame's content script reports password forms, loaded resource hosts, HTTP references and permission states with `page.report`, 2 s after load. Observe-only `webRequest` listeners in `core` record each tab's main-frame redirect chain; on Firefox one blocking `onHeadersReceived` listener reads `getSecurityInfo` and changes nothing. Each fact is stored per tab with the page URL it belongs to, so a late event from an earlier page is never mixed in. `security.site` combines them with the tab's blocking counters and asks `security-engine` for findings and the score. Everything stays in memory and is forgotten with the tab. Download checks (`downloads` optional permission) follow the same pattern: the background reads the item, `security-engine` judges it.

The dashboard is an extension page in `apps/extension/src/pages/` (`dashboard.html`), built with the popup. Hosts files and domain lists compile into `filter-engine` hostname tables; CNAME uncloaking (Firefox) is in `browser-adapters` (`enforcement.ts`) and the DNS view (`dns.check` in `core`) asks the background's enforcement backend.

---

## 4. Runtime contexts and trust boundaries

```mermaid
flowchart LR
  subgraph T1["Trusted: extension origin"]
    BG[background]
    POP[popup]
    DASH[dashboard]
  end
  subgraph T2["Semi-trusted: isolated world in web page"]
    CS[content scripts]
  end
  subgraph T3["Untrusted"]
    PAGE[page JS / DOM]
    MAIN[scriptlets in MAIN world]
    NET[downloaded lists, feeds, imported files]
  end
  POP & DASH -- "RPC: full method set" --> BG
  CS -- "RPC: read-only + page-scoped methods,\nzapper and picker with a session token" --> BG
  PAGE -. "can observe/tamper DOM" .-> CS
  NET -- "parsed as data only" --> BG
  BG -- "named scriptlet + JSON args" --> MAIN
```

Rules:

1. **Only the background mutates configuration.** Every RPC message is validated against a schema (`shared-types`), and the sender is checked (`sender.id === runtime.id`). The sender's context class decides which methods it may call.
2. **Content scripts are treated as potentially compromised**, since a compromised renderer can forge their messages. They get a restricted method set: fetch cosmetic data for *their own* frame's hostname and report page-audit observations. They can never save rules or change settings.
3. **Banish (`picker` in the code) and Snooze (`zapper` in the code) save only inside a session the user started.** Since 3.4.0 the picker's whole UI is in the page script (as the zapper's is): a bar and a sheet in a closed shadow root in the browser's top layer, with a glass layer that takes the pointer. In detail:
   - Only the popup (or the keyboard shortcut) starts the picker (`picker.start`, extension pages only), for its tab. The background makes a session: a random 32-character token, the tab and its host. It injects `picker.js` into the top frame (isolated world; `activeTab` covers a site without host access) and gives it the token, the host and the registrable domain as script arguments. The page cannot read them: they exist only in the isolated world.
   - The content script installs an event hub at `document_start`, before any page script runs, so its window listeners come first in the capture phase. While a tool runs, the hub stops pointer and click events from reaching the page (an overlay that blocks every click cannot stop the tool) and runs the tool's buttons itself. Events a script made are ignored.
   - `picker.save` and `picker.undo` are content-script methods that need the token: the background checks it against the session of the sender's tab, accepts it only from the top frame, checks that the tab is still on the same site, and checks the filter again (`checkPickerFilter`): one hiding rule for that site or a parent domain (all sites only when the user chose it), or one network block rule. Exceptions, scriptlets, styles and HTML filters are refused. The `embedded-page` sender class remains for safety: NoAd frames none of its pages into web pages, and such a sender gets no method.
   - Trade-off: a compromised renderer can read the isolated world's token, so while a session is open it could save one checked filter of those kinds. Before 3.4.0 the UI was an extension-origin frame; the in-page UI was chosen so a full-page overlay at the top z-index cannot cover or block the picker. A session ends after one hour or when the tab closes, and a save is refused once the tab has moved to another site.
   - Saved filters go to the "My filters" list (`custom-myfilters`), compiled and enforced like any custom list. A cosmetic filter is also inserted as a user stylesheet at once.
   - **Pop-up guard and notice (3.4.0).** When a page opens a new tab, the background decides in this order: the site's pop-up policy (Block all or Allow, config `hiding.popups`), then `$popup` filters, then the guard (Medium and up). For the guard it asks the opener frame's content script for the last trusted click (`tabs.sendMessage` to that frame only): a link address or "not a link", and its age. A click under 5 s old on a non-link, or on a link to a different site, that opens a tab on another site (not a sign-in or payment site) closes the tab. A tab that starts with a tracking redirect of the opener's own site which `$urlskip` can read is let through (4.0.1); `$popup` filters still check its target. The notice is sent to the opener tab's top frame with a random token; its buttons call `popups.notice` with that token, which the background accepts only from the top frame of that tab while it is on the same site. It can open that blocked address once, allow pop-ups on that site, or turn the notice off. The click getter answers the background only; the page cannot ask it. 3.8.0: the click record starts at the press (`pointerdown`), a right click clears it, and without a click under 1 s old in the opener frame every frame of the tab is asked (up to 40, 300 ms each; the newest click counts). `content.js` also runs in `about:blank` and `srcdoc` frames (`match_origin_as_fallback`), where it keeps the click record and hides elements, nothing else. A new tab that starts on the opener's site is judged again at each commit for 5 s, unless the click was on the link that opened it or the user clicked in the new tab. Tab-under: for 3 s after a pop-up the opener's own navigations get the same verdict; the top frame is told to `window.stop()`, and if the other page commits anyway `tabs.update` loads the opener again. Navigations from the address bar, bookmarks and Back are never judged.
   - **Notice stack and password notice (4.0.1).** `notice.ts` holds every in-page notice in one closed shadow root in the top layer: one card per key, the newest on top, at most four, one shared hold for all countdowns. `password.check` sends the warning to the tab's top frame, or returns it to the asking frame when no content script answers there. The buttons call `password.notice` with a random token, bound to the tab, the frame and the page host, kept in `storage.session` because a risk stays on screen after the service worker stopped. They can remember the site's name, go back or close that tab.
   - **Messages and private windows (4.0.5).** `MessageService` (core `messages.ts`) keeps the session's blocked pop-ups, blocked pages and password warnings in `storage.session`, at most 50. Each has a `private` flag from `tabs.get().incognito`; normal windows never list a private one, and `tabs.onRemoved` deletes them. When the tab is gone before the flag is known, nothing is stored. `PrivatePages` (`private-pages.ts`) handles a blocked page in a Chromium private tab, where an extension page cannot open and an error page takes no script: `tabs.goBack` when the tab showed a web page before; else, for a tab another page opened, `tabs.remove` and the notice on that page; else a red "!" (`Toolbar.setAlert`) and `action.openPopup`. The notice (`page-notice`) uses the shared notice stack; its buttons call `messages.notice` with a token bound to the tab, the top frame and the page's host. The popup asks `messages.focus` which message to open; the countdown runs in the popup, so it stops when the popup closes. Settings (`notifications.messages` and `notifications.openPopup`, config v22): with Messages off, a message is made for the notice but never kept, and the notice has no **Details**.
4. **Lists, feeds, imports and page content are data.** No `eval`, `new Function`, or remote script. A scriptlet is referenced by name from the bundled library (uBlock Origin's, vendored and hash-checked). Arguments are strings passed as JSON. `trusted-*` scriptlets are accepted only from uBlock Origin's own lists, as in uBO (custom lists and user rules may not use them yet). User scripts contain only packaged files and NoAd's generated dispatcher, whose rule tables are JSON.
5. **CSP:** extension pages use `script-src 'self'; object-src 'self'`, with no `unsafe-eval`. `wasm-unsafe-eval` is not requested ([ADR-0002](adr/0002-typescript-engine-no-wasm.md)).

---

## 5. Filtering engine

### 5.1 Pipeline

```mermaid
flowchart LR
  SRC["raw text<br/>(list / user rules / import)"] --> DET[format detection]
  DET --> PARSE[parse lines]
  PARSE --> VAL[validate + diagnostics]
  VAL --> NORM[normalise]
  NORM --> IR[(IR: NetworkRule ·<br/>CosmeticRule · HostRule)]
  IR --> DEDUP[dedupe + $badfilter]
  DEDUP --> CLASS[classify + precedence tier]
  CLASS --> OPT[optimise]
  OPT --> T1[Chromium DNR compiler]
  OPT --> T2[engine snapshot builder]
  OPT --> T3[cosmetic bundle builder]
  T1 & T2 & T3 --> VER[verify]
  VER --> ACT[atomic activate]
```

Every stage is a pure function from `packages/rule-parser` or `packages/rule-compiler`, so the CLI and tests run exactly the code the extension runs.

### 5.2 Intermediate representation (sketch)

```ts
type RuleOrigin = { listId: string; line: number; layer: 'user' | 'subscription' | 'builtin' };

interface NetworkRule {
  id: number;                       // stable within a compiled set
  origin: RuleOrigin;
  raw: string;                      // original text, for explanations
  action: 'block' | 'allow' | 'allow-document' | 'redirect' | 'removeparam' | 'csp' | 'header';
  important: boolean;
  pattern:
    | { kind: 'any' }
    | { kind: 'hostname'; hostname: string }                    // ||example.com^
    | { kind: 'hostname-path'; hostname: string; rest: string } // ||example.com/ads/*
    | { kind: 'plain'; value: string; anchorStart: boolean; anchorEnd: boolean }
    | { kind: 'regex'; source: string; flags: string };
  matchCase: boolean;
  party?: 'first' | 'third';
  resourceTypes: number;            // bitmask; 0 = all (with the uBO default exclusions)
  initiatorDomains?: DomainCondition;   // $domain= / $from=
  requestDomains?: DomainCondition;     // $to= / $denyallow (as exclusion)
  methods?: number;                 // bitmask
  redirect?: { resource: string; priority: number };
  removeparam?: string | { regex: string } | true;
  csp?: string;
  diagnostics: DiagnosticRef[];     // warnings attached to an accepted rule
}

interface DomainCondition { include: string[]; exclude: string[]; entities: string[] } // entities: example.*
```

`CosmeticRule` covers hide, exception, procedural (parsed operator chain), scriptlet (`name` + `args`), HTML filters (Firefox only) and `:style()`/`:remove()` actions. `HostRule` covers hosts-file and DNS-list entries (`block` or `allow`, exact or wildcard).

Unsupported syntax never disappears silently. It produces a `Diagnostic { code, severity, line, message, hint }`, for example `NOAD-P012 unsupported option $popunder` (severity `warn`, rule dropped). Codes are catalogued in `FILTER_SYNTAX.md` (Phase 3).

### 5.3 Matching data structures

- **Token-indexed buckets** (the approach used by uBO and Ghostery, documented publicly). Each pattern rule is indexed under its *rarest* token, measured by token frequency across the compiled set. A request URL is tokenised once, and only the buckets for its tokens (plus a small "no good token" bucket) are scanned.
- **Hostname tables** for `||host^` rules and host lists: a hash set of hostnames with a label-suffix walk (`a.b.example.com`, then `b.example.com`, then `example.com`). This makes host-list matching O(labels) regardless of list size.
- **Domain conditions** use the same suffix walk over the initiator's hostname. Entity wildcards (`example.*`) use the registrable-domain-minus-suffix computed with `tldts`.
- **Party** = comparing the registrable domains (eTLD+1) of request and initiator, using the Public Suffix List via `tldts`.
- **Snapshot:** the compiled engine serialises to an `ArrayBuffer` (string table, typed-array buckets) stored in IndexedDB. A Chromium service worker or Firefox event page restores it lazily, measured against the startup budget in §10, with no reparsing.

### 5.4 Precedence (deterministic, tested)

Evaluated top-down; the first tier that produces a decision wins. The table is normative: the engine, the DNR compiler (via priority bands) and the simulator all implement it, and one shared test corpus checks them.

| Tier | Source | Outcome | DNR priority band |
|---|---|---|---|
| 0 | Global protection off, or site *disabled* | allow everything | rulesets disabled / `allowAllRequests` 9000 |
| 1 | Session overrides (temporary allow or block from the logger; "proceed once" from the blocked page) | allow beats block | 8000–8999 (session rules: proceed 8000, temporary block 8200, temporary allow 8600) |
| 2 | Per-site policy (block 3P scripts / frames / images, allowlist-only, …) | more specific scope wins; at equal scope, allow wins | 7000–7999 |
| 3 | User exception rules (`@@` in *My rules*) | allow | 6000 |
| 4 | User block rules | block / redirect | 5000 / 5100 |
| 5 | Subscription `@@…$important` (AdGuard) | allow | 4000 |
| 6 | Subscription `$important` block | block / redirect | 3000 / 3100 |
| 7 | Subscription exception `@@` (generic or domain-specific) | allow | 2000 |
| 8 | Subscription block | block / redirect | 1000 / 1100 |
| 9 | none matched | allow | none |

Notes:

- Tier 2 (P5.5a): a site's settings cover the site and its subdomains, and the most specific listed site's settings apply whole. They block scripts (requests, and inline scripts through an appended `Content-Security-Policy: script-src 'none'`), images, frames or third-party requests on pages of the site, and the denylist blocks the site itself wherever it loads. The engine checks them before the lists; Chromium Standard installs them as dynamic rules (ids 100,000–199,999, priority 7000). Those rules name the page's site with `topDomains` where the browser accepts it (probed once with a session rule), else with `initiatorDomains` (the requesting frame), and each excludes its more specific listed subdomains. Cosmetic filtering off removes hiding and scriptlets on the site.
- Profiles (P5.5b): a site profile gives a site its settings by reference; the background resolves it before the backends see the settings, so tier 2 is unchanged. Allowlist-only is a global tier-2 rule: a third-party request (request site ≠ frame site) to a host not on the trusted list is blocked; on Chromium Standard it is one dynamic rule (id 2, priority 7000, `domainType: thirdParty`, `excludedRequestDomains`). A protection profile is a saved setup (mode, lists, Allowlist-only) written back into the configuration when applied; it has no tier of its own.
- Tier 1 (P9.4): temporary rules live in `storage.session` (they survive a service-worker restart, not a browser restart) and never go into backups. Chromium Standard compiles them with the DNR compiler and moves the user bands up (6000 → 8600, 5000 → 8200, offsets kept), session rule ids 100,000–199,999. Firefox and Chromium Full match them with a small engine of their own before tier 2; Chromium Full also installs them as DNR session rules so the backstop agrees.
- Tiers 3–4 are the "My filters" list (`custom-myfilters`, rule layer `user`); every other list, imported files included, is a subscription (tiers 5–8).
- `$badfilter` and duplicates are resolved at compile time, before tiers apply. On Chromium Standard a `$badfilter` cancels only rules in its own ruleset (static rulesets are compiled per list); the simulator notes it.
- `$redirect` is "block, but serve resource X". It sits in the redirect sub-band of its tier, so it beats a plain block in the same tier. This matches DNR's ordering at equal priority (allow > allowAllRequests > block > upgradeScheme > redirect).
- `$removeparam` and `$csp` are *modifiers*. They apply only when the final decision is allow, and have their own exception semantics (`@@…$removeparam`).
- **Browser limitation tier:** if the DNR compiler can't represent a rule (for example, regex budget exhausted), the rule is *not enforced on that browser*. The simulator says so explicitly instead of pretending.

### 5.4.1 Simulator and CLI (Phase 9)

`packages/simulator` is the one place that answers "what does NoAd do with this request": it parses lists for a build (`envFor(target)`), builds the engine, adds draft rules in the user layer, and for Chromium Standard compiles with the build's options and matches with `rule-compiler/src/dnr-match.ts`, a model of DNR matching (priority, then action order allow > allowAllRequests > block > upgradeScheme > redirect, then ruleset, then rule id; `urlFilter`, `regexFilter`, `requestDomains`, initiator, type and method conditions; indexed by host). It reports compile diagnostics for the deciding rules as per-build notes. The extension uses it for `rules.simulate` (the live engine, or for Chromium Standard Chromium's own `testMatchOutcome` when there is no draft). The CLI (`apps/cli`, bundled to `dist/cli/noad.mjs`) uses it for `test-url`; `tests/parity` holds the shared 535-request corpus that the Chromium and Firefox suites run through both.

### 5.5 Enforcement backends (`browser-adapters`)

```mermaid
flowchart TB
  IR[(optimised IR)] --> C1 & C2
  subgraph Chromium
    C1[DNR compiler] --> S1["static rulesets<br/>(bundled at build time)"]
    C1 --> S2["dynamic rules<br/>(user rules, runtime list deltas)"]
    C1 --> S3["session rules<br/>(temporary overrides)"]
    S1 & S2 & S3 --> DNR[[declarativeNetRequest]]
    OBS["webRequest (observe only)<br/>+ onRuleMatchedDebug (unpacked)"] --> LOG[logger / stats]
  end
  subgraph Firefox
    C2[snapshot builder] --> ENG[filter-engine in event page]
    ENG --> WR[[webRequest.onBeforeRequest<br/>blocking]]
    WR --> LOG2[logger / stats<br/>exact attribution]
  end
```

**Chromium (DNR).** Rule budget, verified against `@types/chrome`:

| Pool | Limit | Our use |
|---|---|---|
| Static rulesets declared | 100 | one per bundled list, plus noad-builtin |
| Static rulesets enabled | 50 | profile-dependent |
| Guaranteed static rules | 30,000 (global pool beyond) | bundled default lists |
| Dynamic rules | 30,000 (5,000 "unsafe": redirect / modifyHeaders) | user rules, custom lists, runtime list deltas |
| Session rules | 5,000 | temporary overrides |
| Regex rules | 1,000 per scope | regex filters, after rewriting to `urlFilter` where possible |

Because static rulesets can only change with a new release, list updates downloaded at runtime are applied as a **delta** (`rule-compiler/src/delta.ts`, `browser-adapters/src/dnr-delta.ts`). The downloaded version is compiled exactly as the build compiles the snapshot and diffed rule by rule against the bundled ruleset: rules it no longer has are disabled with `updateStaticRules`, rules it gained go into the dynamic pool (ids from 1,000,000). Regexes not already in the bundled ruleset are checked with `isRegexSupported` first, since one bad regex makes Chromium refuse the whole batch. Deltas are cached per list version. Host-only rules are packed many per DNR rule via `requestDomains`, so a changed hostname replaces one packed rule.

The compiler then merges rules that differ in one list condition only (`initiatorDomains`, `requestDomains`, `topDomains` or `resourceTypes`) into one rule with the union of the lists (`mergeRules` in `dnr.ts`). A list condition matches when any entry matches, so the union matches the same requests. A rule with no domain list absorbs the copies of it that name domains. Merged rules keep the position of the first rule of their group, and lists are split at 10,000 entries like packed hosts. This removes about 900 rules from the bundled rulesets; fewer rules make the browser's index smaller and quicker to build.

Deltas share a budget kept below the browser's limits, leaving room for user rules: 25,000 dynamic rules, 4,000 unsafe, 800 regex and 5,000 disabled static rules. They are allocated in a fixed order (catalogue order, then custom lists; within a list, highest priority first); rules that do not fit are dropped and reported per list. All dynamic rules are replaced in one `updateDynamicRules` call; if Chromium refuses it, the previous rules stay. `lists.budget` reports the live counts read from the browser (the dashboard's **rule-budget meter**). Blocks by added rules are attributed to their list in statistics. Chromium Full applies only the disabling half (`disable-only`): its engine enforces the update in full, and the backstop must not keep blocking what a list removed.

**Firefox (webRequest).** The full engine runs in the background with blocking `webRequest`, giving exact attribution, CNAME uncloaking (`dns.resolve`), HTML filtering (`filterResponseData`) and TLS info (`getSecurityInfo`). DNR is also available in Firefox, but we don't use it for list rules there; we may use it later for startup-race coverage before the event page wakes.

**Chromium Full-engine flavour (policy-installed).** Chrome permits `webRequestBlocking` in MV3 for extensions force-installed by enterprise policy. The `chromium-full` build uses the same engine path as Firefox, with DNR as an early backstop. It is available where policy install of self-hosted extensions is honoured (Linux; domain- or MDM-managed Windows and macOS). See [ADR-0012](adr/0012-chromium-two-flavours.md).

---

## 6. Cosmetic filtering

| Rule class | Mechanism | Timing |
|---|---|---|
| Specific hide (`example.com##.ad`) | background builds a per-hostname stylesheet, injected via `scripting.insertCSS` (user origin) when the frame's content script asks at `document_start` (P5.1; injecting on `webNavigation.onCommitted` comes with scriptlets) | before first paint in most cases |
| Generic low-specificity (`##.ad`, `###banner`) | content-script *surveyor* collects the page's ids and classes (batched, idle-time) and asks for matching generic selectors | incremental |
| Generic high-specificity (complex selectors) | one shared stylesheet, unless `#@#`, `$generichide` or `$elemhide` apply | at commit |
| Procedural (`:has-text`, `:upward`, `:matches-css`, `:xpath`, `:min-text-length`, `:remove()`, `:style()`) | content-script evaluator with **one** throttled `MutationObserver` per frame (rAF-batched, budgeted per frame) | dynamic |
| Scriptlets (`##+js(...)`) | uBlock Origin's scriptlets (vendored, ADR-0013) in the MAIN world: registered as user scripts when the user allows them, otherwise injected when the frame commits | `document_start` with user scripts; at commit otherwise |
| HTML filters (`##^`) | Firefox `filterResponseData` only | response stream: in `onHeadersReceived` for `text/html` documents whose site has HTML filters, the body is buffered (16 MiB cap), decoded (UTF-8, or a declared charset rewritten to UTF-8 in the header), parsed with `DOMParser` (inert), matched with the procedural evaluator (no operators that need rendering), and serialised only if something was removed; otherwise the original bytes are written. Any failure writes the original |

**Implementation (P5.1).** `packages/cosmetic-engine` compiles each list into a JSON bundle, shipped as `cosmetics/<id>.json` for the bundled list versions (Chromium Standard ships no list text) and compiled in the background, then cached per version, for downloaded and custom lists. The background's `CosmeticService` (`packages/core/src/cosmetics.ts`) merges the enabled lists and answers two content-script methods, always for the sender's own frame as the browser reports it:

- `cosmetic.page`: injects the frame's stylesheet (domain-scoped hides, high-generic hides, `:style()` rules, and attribute rules for procedural hiding) and returns the procedural filters plus a random attribute token;
- `cosmetic.generic`: given the class and id names the surveyor found, injects the matching low-generic selectors.
- `page.report` (P5.5e): once per frame, 2 s after load, the script's own main-thread cost and, from the top frame, whether the site marks the page as not free (`isAccessibleForFree: false`). Stored in memory per tab, at most 50 frames, cleared when the tab loads a new page or closes; the popup reads it with `page.info`. It records facts about the sender's own frame only and changes no setting.

**Overlays (P5.5e).** In Strong and Aggressive mode the top frame's content script also runs a scroll guard: when `html` or `body` is locked with `overflow: hidden`, the page is taller than the window, no visible fixed element covers the centre of the window (`elementsFromPoint`), and a fixed element within four levels of `body` has no layout box (hidden), it sets `overflow-y: auto !important` inline on the locked elements, and removes it again if a visible overlay comes back. NoAd never clicks, answers or dismisses a consent tool.

Every selector becomes its own `selector{display:none!important}` rule, so an invalid one only loses itself. Selectors and declarations are checked first: no braces, comments, unbalanced strings or brackets, `url()`, `@import` or `image-set()`. Exceptions (`#@#`) apply across lists. `$elemhide`, `$generichide`, `$specifichide` and `$document` exceptions are matched by a small filter engine built from those rules alone. Blank, `srcdoc` and `data:` frames (no hostname of their own) get the rules of the nearest frame around them that has one; the background finds it with `webNavigation.getFrame`, not from the page (4.0.5). Not yet handled: `:others()`, `:matches-prop()`, `:shadow-dom()` and `:-abp-properties()` (dropped with a reason).

**Scriptlets and redirect resources (P5.2, [ADR-0013](adr/0013-scriptlets-user-scripts-redirects.md)).**

Packaging:

- uBlock Origin 1.77.4's scriptlets and resources are vendored unmodified under `vendor/ublock/`, with a SHA-256 lock checked by every build.
- `packages/scriptlets` generates one file per scriptlet (`scriptlets/<name>.js`). Each registers uBO's function under `<per-build key>:<name>`.
- Resources go in `war/` (web-accessible; per-session address on Chromium).
- Lists name scriptlets and pass string arguments. Aliases and the `.js` suffix are normalised on both sides, so exceptions match any spelling.
- `trusted-*` scriptlets and resources are accepted only from uBO's own lists.

Injection:

- **User scripts.** When the user has allowed them, `UserScriptSync` (`packages/core/src/user-scripts.ts`) registers each scriptlet with the sites its rules name. The registration is the packaged file plus a dispatcher with the rules; it runs at `document_start` in the MAIN world, in every frame, and excludes paused sites. The dispatcher re-checks includes, excludes and exceptions in the page. Each site gets one match pattern, `*://*.d/*` (it matches `d` too; an IP address gets `*://d/*`): Chromium rebuilds its index of all the patterns on every register or update and holds page loads until it is done, so the pattern count sets that delay (48,500 patterns: 5 s; 24,000 of this kind: 1.2 s). `includeGlobs` would make updates cheap, but Chromium ignored them in testing (the scripts ran on every page), so NoAd does not use them.
- **Registration cost.** Each `userScripts.register` or `update` call makes Chromium rebuild its index of every registered pattern, and page loads wait for it: about 1.3–1.7 s with the bundled lists (91 registrations, 30,269 patterns, Aggressive), whatever the size of the call; `unregister` takes about 25 ms. `UserScriptSync` therefore changes only what changed (registration ids carry a digest of their content): it unregisters the ids that left the plan and registers the new ones in **one** call. Chromium refuses a whole batch for one bad registration; NoAd then drops the scriptlet the error names (all its shards) and tries again, at most 3 register calls per change. It never registers one script at a time: 10 single calls took 29 s, so a plan of 91 would hold page loads for minutes. What did not register is injected at commit.
- **Commit time.** On `webNavigation.onCommitted`, the background injects the rest with two `executeScript` calls that do not wait for each other (files, then the calls). Whichever runs second performs the calls, once each. This covers entity rules, resource scriptlets, and everything when user scripts are not allowed.
- No call runs twice: the background subtracts what the user scripts cover for that host.
- In both paths, the registry key is removed once the calls have run.

Redirects:

- On Chromium Standard, redirect rules live in per-list `<list>-redirects` rulesets, enabled only with all-sites access. Chromium neither redirects nor falls back to a block without host access, so each list's own ruleset blocks the same requests.
- The webRequest engine redirects to `war/<name>` directly.

Functional preservation:

1. **Hide, don't delete**: `display:none !important` via stylesheet, which is reversible. `:remove()` is honoured only where a list explicitly asks for it.
2. **The overlay unlock** helper (cookie or newsletter modals) restores `overflow` on `html` and `body` only when a matched overlay was hidden, and is reverted on undo.
3. **Content guard:** user and picker rules that would hide an element containing the page's main content (the largest text-density block, `<main>`, `<article>`) need an explicit confirmation.
4. **Consent:** we don't auto-click consent buttons, and the default lists only hide banners. A note explains that hiding a banner is *not* a consent choice.
5. When hiding a modal reveals content that is still gated server-side, the popup says so: "This site restricts content on the server; hiding the overlay cannot unlock it."

---

## 7. DNS-oriented filtering

An extension cannot see or replace DNS resolution. NoAd's "DNS filtering" is **hostname-level request filtering driven by DNS-style lists**, implemented as:

- hosts, DNS-blocklist and wildcard formats parsed into `HostRule`s, then compiled to DNR `requestDomains` blocks (Chromium) or engine hostname tables (Firefox);
- `main_frame` navigations to blocked hosts redirect to an extension **blocked page** with source attribution and a "proceed once" button. The engine (Firefox, Chromium Full) redirects in `onBeforeRequest` and keeps a per-tab host it lets through. Chromium Standard cannot redirect a DNR block to an extension page without all-sites redirect rules, so the background swaps the page in on `webNavigation.onErrorOccurred` (`ERR_BLOCKED_BY_CLIENT`) when `onRuleMatchedDebug` reported NoAd's rule; proceed adds a session allow rule (priority 8000, `tabIds`, `requestDomains`, `main_frame`), removed when the tab closes. The page reads only its own tab's record (`blocked.info`), kept in `storage.session`;
- **CNAME uncloaking** (Firefox only, opt-in, config v6 `cnameUncloak`): for a non-document request no rule decided, `dns.resolve(host, ['canonical_name'])` (cached 10 minutes, 5,000 hosts); when the canonical name is on another registrable domain, the URL is matched again with that host and blocked if a rule blocks it. IP hosts are skipped; a failed lookup lets the request through.

The DNS dashboard explains the four layers (extension filtering, browser secure-DNS, external filtering resolver, OS DNS) and links to the browser's own secure-DNS settings. **NoAd never changes system or browser DNS settings.**

---

## 8. Filter-list management: the safe update pipeline

Implemented in `packages/filter-list-manager` (Phase 4.3); the background's `ListService` (`packages/core/src/lists.ts`) schedules it and exposes it over RPC (`lists.*`, extension pages only).

```mermaid
sequenceDiagram
  participant SCH as Hourly alarm (noad-list-updates)
  participant FLM as ListManager (one operation at a time)
  participant NET as fetch
  participant STO as IndexedDB (ListStore)
  participant ENF as enforcement backend
  SCH->>FLM: lists that are due (auto-update on)
  FLM->>NET: GET, credentials omitted, If-None-Match / If-Modified-Since, 60 s timeout
  NET-->>FLM: body, streamed and aborted past 25 MiB
  FLM->>FLM: final URL still HTTPS, content type, strict UTF-8, format sniff
  FLM->>NET: !#include files (same origin and directory, 2 levels, shared size cap)
  FLM->>FLM: normalise, SHA-256, parse and analyse, sanity gates
  alt gates pass
    FLM->>STO: store version, flip the active pointer
    FLM->>ENF: refresh(list)
    alt activation fails
      FLM->>STO: flip back (automatic rollback)
    end
  else a gate fails
    FLM->>STO: hold the download for the user (accept or discard)
  else download or format fails
    FLM->>FLM: keep the version in use, record the error, back off
  end
```

- **Untrusted input.** List servers are untrusted. Only HTTPS (plain HTTP only to `localhost`, `127.0.0.1` or `[::1]`), no credentials in URLs, no cookies sent, a redirect to a non-HTTPS address is refused, HTML/JSON/binary bodies are refused before parsing, and invalid UTF-8 is an error. `!#include` may reach only the list's own directory (or below) on the same origin, two levels deep, each file once, within the same size cap. An imported file is sniffed the same way and its include lines are never fetched. `packages/filter-list-manager/src/hostile.test.ts` covers these cases.
- **Sanity gates.** No rules at all; fewer than half the content lines valid (from 20 content lines); more than 50 % of rules lost, or more than 4× growth, against a previous version of at least 100 rules; more than 500,000 rules. A gated download is **held**: the version in use stays, and the user sees the problems and can accept or discard it.
- **Versions.** Each list keeps up to three downloaded versions (plus the bundled snapshot for catalogue lists). Rollback moves to the next older version, finally the bundled one, and remembers the version it left, so the same download is not activated again by the next check. Activation failure rolls back automatically.
- **Schedule.** The next check follows the list's `! Expires:` header, clamped to 12 h–14 d (4 d without one). Failures back off 1 h, doubling, up to 24 h. Unchanged downloads (304, or the same hash) cost nothing more.
- **Activation.** Firefox and Chromium Full rebuild the engine with the new version off to the side; the old engine serves until the swap (segments of unchanged lists come from the cache). Chromium Standard enforces the version as a DNR delta (§5.5).
- **Custom lists.** Up to 20, subscribed by URL (the host must be granted first) or imported from a file. Only lists with a downloaded version are enforced. Their rules are always "added" rules on Chromium Standard.
- **Intelligence** (`filter-list-manager/src/intelligence.ts`, RPC `lists.intelligence`, run on demand). Each list is parsed once. Every rule is normalised (the parsed rule without its source text, so option order and letter case don't matter) and hashed to 53 bits. The sorted hashes give rules per list, rules only in that list, rules shared with others, duplicates within a list, and pairwise overlap (Jaccard, and how much of the smaller list is inside the larger).
  - Warnings: near-duplicate lists (≥ 90 %); overlap (≥ 30 %, or ≥ 80 % contained); ≥ 10 % ignored lines; internal duplicates; staleness (older than 3× its update interval and a week); oversized lists (> 200,000 rules or 10 MiB); plain-HTTP sources; and, for non-catalogue lists, broad "allow everything" exceptions or lists that are mostly exceptions.
  - Results are cached per set of list versions and per day. Warnings are explained and never acted on automatically.
  - Chromium Standard ships only compiled rulesets, so lists still on their bundled version are reported as not analysed until their first update.
- **Backup import** (`filter-list-manager/src/backup-import.ts`, RPC `backup.preview` / `backup.apply`). uBlock Origin and AdGuard (browser extension) JSON backups are untrusted input: type-checked field by field, with own-property lookups only.
  - List ids map through tables generated from uBO's `assets.json` and AdGuard's FiltersRegistry (`scripts/update-import-sources.ts`). Catalogue equivalents are turned on, with the smallest mode that covers them (never Aggressive). Other lists are subscribed by their published HTTPS address.
  - "My filters" / user rules become a custom list. Trusted sites given as whole hostnames become paused sites.
  - Everything else appears in the compatibility report as approximated, unsupported or skipped.
  - The plan is recomputed from the file on apply. The configuration is saved first (`config.backups`, `config.restore`), so the import can be undone.

---

## 9. Storage layout

| Data | Store | Notes |
|---|---|---|
| Settings, profiles, per-site policies, my rules | `storage.local` (`config:v{n}`) | small, JSON, schema-versioned |
| Downloaded list versions (up to 3 per list) and update state | IndexedDB blob store, `list/<id>/text/<seq>` and `list/<id>/meta` | text; state validated on read (unreadable state starts fresh) |
| Compiled engine segments; Chromium DNR deltas | IndexedDB blob store, `seg/…` and `dnrdelta/<id>/<version>` | binary / JSON; caches, rebuilt when missing |
| Catalogue cache | IndexedDB `catalog` | |
| Statistics | IndexedDB `stats` | **daily aggregates only**: counts by category, list and blocked third-party domain; 30-day default retention |
| Activity history (list updates and failures, threats, risky downloads, settings and protection changes) | `storage.local` `activity` | newest first, at most 500 entries; one-click clear |
| List-recommendation counts (opt-in) | `storage.local` `recommendations` | counts only (pages, pages with a consent banner, pages per language); deleted when the setting is turned off |
| Per-tab page reports (content-script cost, paywall mark, breakage signs) | memory only | reset at each top-frame navigation; forgotten when the tab closes |
| Restore points | `storage.local` `config.backup.<time>` | settings before a backup or uBO/AdGuard import, a restore, applying a protection profile, importing profiles, and a repair of damaged settings; the last 5 |
| My filters versions | `storage.local` `myfilters.versions` | the text each save, picker or logger rule and backup import replaced; the last 20, at most 4 MB |
| Temporary rules (`sessionRules`), per-tab state | `storage.session` | cleared on browser restart |
| Developer debug log | memory only (200 entries) | failed RPCs and syncs; messages only |
| Request logger | **memory only** (ring buffer, 5,000 entries) | recorded only while a logger view reads (capture stops 15 s after the last read and the buffer is emptied); nothing persisted. Exports are files the user saves. |

Migrations are pure `vN → vN+1` functions with fixture tests. **Storage budget:** when total usage exceeds a configurable threshold (default 200 MB), statistics and activity are pruned oldest-first and the user is notified. Lists and configuration are never pruned. "Clear statistics" is always one click away.

No first-party page URLs or browsing history are persisted by default. A per-site (first-party hostname) breakdown is opt-in.

---

## 10. Performance budgets (to be enforced in CI from Phase 3)

| Metric | Budget | Measured by | Phase 4 measurement (`docs/BENCHMARKS.md`) |
|---|---|---|---|
| Parse + compile EasyList + EasyPrivacy (~100k lines) | < 1.5 s on CI runner (Node) | `scripts/bench.ts` | 0.46 s ✅ |
| Snapshot restore (background cold start) | < 50 ms | `scripts/bench.ts`; Firefox suite (Phase 10) | Node (1.0.0): 41 ms (Medium), 48 ms (Aggressive) ✅. Firefox 162: 278 ms ✗ (528 ms before the cached lists were read in parallel); see PERFORMANCE.md |
| Engine match, p99 per request | < 0.05 ms | `scripts/bench.ts` over the differential corpus | 4.0.0, best of 3: 0.043 ms (Medium) ✅, 0.073 ms (Strong) ✗; single run 0.068 ms (Medium) ⚠ |
| Engine memory, default lists | < 40 MB heap | `scripts/bench.ts` | 4.0.0: 14 MiB (Medium), 23 MiB (Aggressive) ✅ |
| Popup first render | < 150 ms | `budgets.chromium.spec.ts` (`noad-ready` mark: tab and state on screen) | Phase 8: 29 ms median ✅ |
| Dashboard first meaningful render | < 600 ms (lazy panels) | `budgets.chromium.spec.ts` (Overview with state and statistics) | Phase 8: 40 ms median ✅; Statistics section content < 390 ms ✅ |
| Content-script cost, idle page | Chromium: < 2 ms at load, < 3 ms in total with the top-frame checks after load; Firefox: < 5 ms at load (Phase 5), < 7 ms in total (Phase 10) | browser fixture tests (`page.report`) | Phase 10 (1.0.0): Chrome 1.9–2.2 ms in total, of which 1.2–1.4 ms at load ✅; Edge 2.2–2.3 ms in total ✅; Firefox: see PERFORMANCE.md |
| Reader Mode activation (typical article) | < 250 ms | fixture corpus (32 articles), in the browser | Chromium: median 6 ms, p95 14 ms ✅; Firefox: median 13–14 ms, p95 18–20 ms ✅ (extraction and first render in the page) |

The engine budgets apply to Firefox and Chromium Full only; Chromium Standard enforces through DNR. Phase 3 missed three of them (0.8 s rebuild at every start, 0.13 ms p99, 57 MiB); the Phase 4 compact engine and cached snapshot brought them within budget, except the single-run p99, which GC noise pushes over. Precise benchmarks are run by hand, because shared CI runners are too noisy to gate on; since Phase 10, `tests/performance/engine-budgets.test.ts` gates the engine in every CI run with limits three to five times the measured values, so that only large regressions fail.

The numbers are initial targets and will be revised after the first measurements, with the revisions recorded. Revision (Phase 5): the Firefox content-script budget is 5 ms. Firefox measured 3.2–4.3 ms on the idle fixture, and a cheaper scan did not change it (`docs/BENCHMARKS.md`). We never claim zero overhead. Revision (Phase 10): the Chromium figure includes the top-frame checks Phase 8 added (paywall, anti-adblock message, consent banner, language, security facts), which run once, 2 s after load, and cost 0.6–0.8 ms (anti-adblock 0.3–0.5 ms, already one native XPath query). The work at load (1.2–1.4 ms) stays within 2 ms; the total is gated at 3 ms. The same split in Firefox 162: 4.2 ms at load (within 5 ms), 5.5 ms in total, gated at 7 ms. Current measurements: `docs/PERFORMANCE.md`.

---

## 11. Reader Mode

The decision ([ADR-0006](adr/0006-reader-mode-readability-hybrid.md)) is to use Mozilla Readability (Apache-2.0) as the extraction core, with our own layers, chosen for both quality and efficiency:

- **On-demand only.** `reader.js` (Readability and the overlay, 86 KB minified) is injected with `scripting.executeScript` into the top frame when the user activates it: the popup button or the `toggle-reader` command (`Alt+Shift+M`), both of which grant `activeTab`. Auto-activation runs on `webNavigation.onCompleted` (top frame) for sites the user chose, only where NoAd has site access, and opens only if `isProbablyReaderable` says the page is an article. Nothing runs on other pages.
- **Pre-pruned clone.** The document is cloned and the live tree and the clone are walked together: elements the live page hides (computed style, so NoAd's cosmetic filters count), page chrome (`nav`, `aside`, `form`, dialogs, banner/navigation/complementary roles, `[hidden]`, `[aria-hidden]`) and in-text ad slots are removed from the clone. AMP images become plain images. Then Readability runs on the clone (its serializer returns the element, so no HTML string is built). The live page is only read.
- **Our layers.** Metadata (JSON-LD, also in `@graph`; OpenGraph and `<meta>`; `rel=author`; `<time>`), the lead image Readability drops, the "Headline | Site" title fix, per-site article selectors, and failure detection (too little text, mostly links, a list of short items) with a clear message. The result is rebuilt in the page from an allowlist with `createElement`: no scripts, handlers, styles, frames, forms or SVG; links and images only http(s), `mailto:` and `#` (small raster `data:` images allowed); lazy images use their real source.
- **Reversible presentation.** A host element appended to `<html>`, with inline `!important` styles and a **closed shadow root**, is raised to the top layer as a manual popover. Styles go in through a constructed stylesheet (not subject to the page's CSP), with a `<style>` fallback. `<body>` gets `inert` while it is open. Closing removes the host, removes `inert` (unless the page had set it), returns focus and the scroll position. Nothing else in the page changes: tests compare `documentElement.outerHTML` before and after on every corpus page.
- **Preferences.** Config v8 `reader`: defaults and per-site entries (auto-open, selector, own preferences). The overlay saves changes through `reader.savePrefs`, a content-script method that changes only preferences, for the site of the sender's top frame as the browser reports it.
- **Fonts.** Each bundled font is a script, `reader-fonts/{serif,sans,mono,display}.js` (55–255 KB), that leaves the font bytes on a global of the isolated world. The background injects the ones the preferences need together with `reader.js`; the overlay asks for others (a font change, code blocks) through `reader.fonts`, a content-script method that only injects those bundled files into the sender's own top frame. The overlay adds `FontFace` objects made from the bytes to `document.fonts` while it is open and deletes them on close. Nothing is fetched, nothing is web-accessible, and the page's CSP does not apply. The page can see the faces in `document.fonts` while Reader view is open, as it can see the host element.
- **Read aloud.** `speechSynthesis` in the isolated world, one utterance per block, with a voice whose `localService` is true (never the browser's default, which can be an online voice).
- No paywall or auth bypass: we extract only what is already in the DOM.

---

## 12. UI architecture and design direction

- Popup and dashboard are React + TypeScript + Tailwind CSS v4, built with Vite. Dashboard sections are route-level lazy chunks. The rule editor uses CodeMirror 6 (with our own filter-syntax language mode), the time series use uPlot, and the tracker graph uses `d3-force` on canvas or SVG.
- **Simple / Advanced mode.** Both views are backed by the same data, and Advanced reveals the dense panels: logger columns, raw rules, per-site matrix and developer diagnostics.
- **Visual language: a "cyberpunk-inspired command centre"**, chosen by the product owner, with legibility rules so the style never obscures data:
  - Dark: near-black blue-tinted base (`#07080D` / surfaces `#0F1219`, `#161A24`) with high-voltage accents: **volt yellow** (primary action), **cyan** (allowed / info), **magenta** (blocked), **lime** (protected / OK), **amber** (warning), **crimson** (threat).
  - Light: an off-white base with the same hues darkened for text contrast. Yellow is used as a fill with dark ink, never as text.
  - Angular motifs: chamfered panel corners (`clip-path`), hairline borders, corner-bracket focus rings, a geometric display face for headings and the wordmark (Space Grotesk, OFL), Inter for body text and JetBrains Mono for data. All fonts are bundled locally and never loaded from a CDN.
  - Glow and motion only on interaction and state changes (120–200 ms). No glitch or scanline effects on data. `prefers-reduced-motion` and `prefers-contrast` are honoured. WCAG 2.2 AA contrast is enforced in token tests, and colour is never the only carrier of meaning.
  - The look is original: it uses no CD PROJEKT assets, fonts or logos.
  - **3.0 (CHAMELEON): the look is a set of user choices** (`config.ui`, v16), applied by `applyTheme` and data attributes on the root element: the accent (`--noad-volt` is the fill, `--noad-accent` the line and text colour per theme; the logo also takes the accent since 3.1), `--noad-font-display`, `data-shape` (clip paths and outlines), `data-grid`, `data-density` and `data-motion`. The dashboard also gets one `data-fx-<idea>` attribute per animation choice; the CSS in `theme.css` reads them, so no animation code runs unless chosen. Motion Reduced and Off, and the system's reduce-motion option, stop all of them except short fades (Reduced). The theme-change animation uses view transitions where the browser has them.
  - **3.1: the accent reaches outside the pages.** The toolbar icon is drawn per accent at build time (`scripts/render-icons.mjs` writes `icons/<accent>/`; `Toolbar` picks the set). Since 4.0.1 each set has `light-` copies for NoAd's light theme. A service worker cannot read the system's dark mode, so with the theme System the popup and the dashboard report it (`ui.systemDark`, kept in `storage.local`). The light theme's own colours are in `ACCENT_COLOURS[…].light` (`edge`, `deep`) and one block of `theme.css`. A private window cannot open the skip page (spanning mode): `UrlSkipService` sees the blocked load in `webNavigation.onErrorOccurred` and opens the target with `tabs.update`. Reader view gets the accent's fill and its dark and light line colours in `ReaderPageConfig.accent` and sets them as CSS variables on its shadow root; High contrast ignores them. The tracker graph keeps the layout in data coordinates and moves the SVG `viewBox` (`useGraphView`), so zoom and pan never re-run the layout.
  - **4.0 (ZENITH): one look for the page tools, one set of controls.** The background builds a `ToolLook` (theme, accent fill and line colours, shape, motion) with `toolLook()` and sends it with the start message of Snooze, Banish and the pop-up notice; `tool-look.ts` checks every value (`safeLook`) before it becomes a style in the tool's closed shadow root. The tools use the system font, because a web-accessible font would let a page detect NoAd. `shared/appearance-rows.tsx` holds the display controls for both Appearance and the setup, `shared/previews.tsx` their pictures and the live previews (Reader colours from `@noad/reader-mode/themes`, compared with the real styles in a test). `power-art.tsx`, `power.tsx` and `power.css` in `ui-components` hold the six power buttons: the state changes at once, the CSS classes `lit` and `dn` play the start and the power-down, and an IntersectionObserver pauses the movement off the screen. `shared/setup-presets.ts` maps the setup's Recommended and Maximum to ordinary settings: no separate "setup state" is stored. `shared/tour.tsx` draws the tours; `config.tours` keeps which ones the user has seen.
  - The toolbar badge (`core/toolbar.ts`) follows the accent: the count in the accent colour, a pause sign in the paired opposite colour on a paused site, and a grey icon with no number while NoAd is off on all sites.

---

## 13. Repository layout

```
noad/
├── apps/
│   ├── extension/      # manifests per target, background, content scripts, popup, picker, blocked page
│   └── cli/            # Node CLI using the same packages
├── packages/           # see §3.1
├── tests/
│   ├── integration/    # multi-package flows (update → compile → activate → rollback)
│   ├── browser/        # Playwright (Chromium, Edge, Brave/Opera/Vivaldi via executablePath) + Firefox via web-ext/Marionette
│   ├── regression/     # one test per fixed bug
│   ├── performance/    # benchmarks with realistic lists
│   └── fixtures/       # test pages (ads, trackers, banners, modals, SPA, articles), list samples
├── docs/
├── scripts/            # build, package, release, list snapshot tooling
└── .github/workflows/
```

Unit tests sit next to the code they test (`packages/*/src/**/*.test.ts`), so each package can be tested on its own. `tests/` holds the cross-cutting suites.
