# API

NoAd 1.0 has two programming interfaces:

1. **The `noad` command-line tool**, for list authors and for scripts. It uses the same parser,
   engine, compiler and simulator as the extension.
2. **The internal message API** between the extension's pages, its content scripts and its
   background. It is documented here for contributors and for security review. It is **not** a
   public API: web pages and other extensions cannot call it.

There is no local HTTP API and no native-messaging host in 1.0. A local API (a native-messaging
companion) is planned after v1 ([ADR-0008](adr/0008-cli-now-local-api-later.md)).

## 1. Command-line tool

`pnpm build` writes `dist/cli/noad.mjs` (Node 22+). Releases include it as
`noad-cli-<version>.mjs`.

```bash
node dist/cli/noad.mjs help
```

| Command | What it does |
|---|---|
| `validate <file...>` | Checks filter lists and reports problems by line. |
| `inspect <file>` | Shows what a list holds: format, metadata, rule kinds. |
| `compile <file...>` | Compiles lists to Chromium DNR rulesets within the build's limits. |
| `test-url <url>` | Says what each NoAd build does with one request, and why. |
| `test-url --corpus <file>` | The same for many requests: JSON lines in, JSON lines out. |
| `import <file>` | Reads a NoAd, uBlock Origin or AdGuard backup and reports what carries over. |
| `export <backup>` | Writes one part of a NoAd backup (lists, rules, allowlist, …) as JSON or text. |
| `diagnose` | Checks the bundled lists, the DNR budgets and a build. |

Common options: `--json` (machine-readable output), `--target firefox|chromium-full|chromium-standard`.
Exit codes: `0` success, `1` problems found, `2` usage error. Every option is described in
[apps/cli/README.md](../apps/cli/README.md).

Example: test one request against the Medium lists and a draft rule.

```bash
node dist/cli/noad.mjs test-url https://ads.example/ad.js --initiator https://news.example/ --rule '@@||ads.example^'
```

## 2. Internal message API

### 2.1 Envelope

Every request is one `runtime.sendMessage` call with this object:

```json
{ "noad": 1, "method": "lists.setEnabled", "params": { "id": "easylist", "enabled": false } }
```

The answer is `{ "ok": true, "result": … }` or `{ "ok": false, "error": { "code": "NOAD-R00x", "message": "…" } }`.

| Code | Meaning |
|---|---|
| `NOAD-R001` | Unknown method. |
| `NOAD-R002` | The envelope or the parameters failed validation (strict schemas: unknown keys are refused). |
| `NOAD-R003` | The method is not allowed from this sender. |
| `NOAD-R004` | The handler failed. Only the message is returned, never a stack. |

Definitions: `packages/shared-types/src/rpc.ts` (methods, parameter schemas, result types),
`packages/browser-adapters/src/messaging.ts` (dispatch). Handlers: `packages/core/src/background.ts`.

### 2.2 Senders

The background decides the sender's kind from browser-provided fields only (`sender.id`,
`sender.url`, the tab), never from the message:

| Kind | Who | Column |
|---|---|---|
| `extension-page` | popup, dashboard, onboarding, blocked page | E |
| `content-script` | NoAd's content script in a web page (treated as possibly compromised) | C |
| `embedded-page` | an extension page framed by a web page (NoAd frames none; this sender gets no method) | F |

A message from another extension, or from an extension page that pretends to be one, is refused.
`tests/security/message-boundaries.test.ts` checks every method against every sender kind.

### 2.3 Methods

Parameters are the keys of each method's strict schema; `—` means none.

| Method | Senders | Parameters |
|---|---|---|
| `system.ping` | EC | — |
| `cosmetic.page` | C | — |
| `cosmetic.generic` | C | keys |
| `page.report` | C | costMs, passes, paywall, antiAdblock, consent, lang, security |
| `page.info` | E | tabId |
| `page.loaded` | E | tabId |
| `capabilities.get` | E | — |
| `config.get` | E | — |
| `config.update` | E | ui, stats, storage, notifications, recommendations, tours |
| `config.backups` | E | — |
| `config.restore` | E | key |
| `onboarding.complete` | E | — |
| `protection.get` | E | — |
| `protection.update` | E | enabled, mode, cnameUncloak, resumeAfter |
| `protection.pauseSite` | E | hostname, paused, minutes |
| `protection.allowlistOnly` | E | enabled, hosts |
| `sites.set` | E | host, patch |
| `sites.reset` | E | host |
| `blocked.info` | E | — |
| `blocked.proceed` | E | — |
| `dns.check` | E | host |
| `rules.simulate` | E | request, draft, model |
| `security.site` | E | tabId |
| `security.check` | E | url |
| `security.downloads` | E | — |
| `privacy.get` | E | — |
| `privacy.update` | E | blockNotificationPrompts, fingerprintGuard, fingerprintStrong, scamGuard, clipboardGuard, cleanCopiedLinks, sessionRecorders, passwordWarning, httpsUpgrade, forget, urlCleaning |
| `privacy.setBrowser` | E | id, value |
| `reader.toggle` | E | tabId |
| `reader.state` | E | tabId |
| `reader.savePrefs` | C | prefs, siteOnly |
| `reader.fonts` | C | names |
| `reader.get` | E | — |
| `reader.setDefaults` | E | theme, fontSize, fontFamily, lineHeight, width, images, focus, speechRate, speechVoice |
| `reader.setSite` | E | host, patch |
| `profiles.get` | E | — |
| `profiles.saveProtection` | E | name, id |
| `profiles.applyProtection` | E | id |
| `profiles.saveSite` | E | name, settings, id |
| `profiles.rename` | E | id, name |
| `profiles.duplicate` | E | id |
| `profiles.delete` | E | id |
| `profiles.assign` | E | host, id |
| `profiles.export` | E | — |
| `profiles.import` | E | text |
| `stats.summary` | E | — |
| `stats.overview` | E | — |
| `stats.details` | E | — |
| `stats.graph` | E | — |
| `stats.clear` | E | — |
| `perf.get` | E | — |
| `activity.read` | E | — |
| `activity.clear` | E | — |
| `notifications.state` | E | — |
| `recommendations.get` | E | — |
| `recommendations.clear` | E | — |
| `lists.get` | E | — |
| `lists.update` | E | — |
| `lists.rollback` | E | id |
| `lists.acceptHeld` | E | id |
| `lists.discardHeld` | E | id |
| `lists.setEnabled` | E | id, enabled |
| `lists.setAutoUpdate` | E | enabled |
| `lists.addCustom` | E | title, url |
| `lists.importCustom` | E | title, text |
| `lists.removeCustom` | E | id |
| `lists.budget` | E | — |
| `lists.intelligence` | E | — |
| `lists.noad` | E | — |
| `backup.preview` | E | text |
| `backup.apply` | E | text, choose |
| `backup.export` | E | — |
| `backup.importPreview` | E | text |
| `backup.import` | E | text |
| `picker.start` | E | tabId |
| `picker.save` | C | token, filter, generic |
| `picker.undo` | C | token, filter |
| `popups.recent` | E | tabId |
| `popups.setPolicy` | E | host, policy |
| `popups.open` | E | tabId, id |
| `popups.notice` | C | token, action |
| `messages.list` | E | private |
| `messages.clear` | E | private |
| `messages.read` | E | id |
| `messages.focus` | E | tabId |
| `messages.act` | E | id, action |
| `messages.notice` | C | token, action |
| `myFilters.get` | E | — |
| `myFilters.view` | E | — |
| `myFilters.save` | E | text |
| `myFilters.version` | E | at |
| `myFilters.remove` | E | filter |
| `myFilters.add` | E | filter |
| `myFilters.addRule` | E | filter |
| `ui.systemDark` | E | dark |
| `urlskip.resolve` | E | — |
| `forget.site` | E | host |
| `page.recorders` | C | ids |
| `password.check` | C | — |
| `password.used` | C | — |
| `password.notice` | C | token, action |
| `password.clear` | E | — |
| `https.get` | E | — |
| `zapper.start` | E | tabId |
| `zapper.zap` | C | token, selector |
| `zapper.undo` | C | token, selector |
| `hiding.temp` | E | tabId |
| `hiding.tempAll` | E | — |
| `hiding.tempRemove` | E | tabId, host, selector |
| `hiding.tempClear` | E | tabId |
| `hiding.tempKeep` | E | tabId, host, selector, scope |
| `hiding.unlock` | E | tabId |
| `hiding.setAnnoyances` | E | host, kinds |
| `https.clear` | E | — |
| `myDomains.get` | E | — |
| `myDomains.add` | E | domains, kind |
| `myDomains.import` | E | text, kind |
| `myDomains.remove` | E | domain |
| `sessionRules.get` | E | — |
| `sessionRules.add` | E | filter |
| `sessionRules.remove` | E | filter |
| `sessionRules.clear` | E | — |
| `diagnostics.get` | E | — |
| `diagnostics.clearLog` | E | — |
| `logger.read` | E | since |
| `logger.clear` | E | — |

### 2.4 Changing the API

- Add the method to `RPC_METHODS` and `RpcResults` (`rpc.ts`), its handler in `background.ts`,
  and its row here. `tests/integration/api-doc.test.ts` fails when this table and `rpc.ts`
  disagree.
- Give content scripts and framed pages a method only after a security review; the security test
  pins their lists.
