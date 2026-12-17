# @noad/cli — the `noad` command

Command-line tools that use the same packages as the extension: the parser,
the filter engine, the DNR compiler, the rule simulator and the importers.
For the same lists, `noad` decides every request as the extension does
(checked on a shared corpus, see `docs/TESTING.md`).

```bash
pnpm build:cli
node dist/cli/noad.mjs help
```

| Command | What it does |
|---|---|
| `validate <file...>` | Parses lists; reports problems by line, and rules Chromium Standard cannot enforce. Exit 1 on errors. |
| `inspect <file>` | Format, metadata, rule kinds, includes, the domains with most rules. |
| `compile <file...> [--out dir]` | Chromium DNR rulesets with the build's limits (30,000 rules, 1,000 regex rules per ruleset) and regex verdicts. Exit 1 when a ruleset is over budget. |
| `test-url <url>` | Firefox, Chromium Full and Chromium Standard decisions for one request: deciding rule, overridden rules, removed parameters, CSP, per-browser notes. `--rule`/`--draft` test rules without saving. |
| `test-url --corpus <file.jsonl>` | The same for many requests: one compact JSON line per request. |
| `import <file> [--out noad.json]` | Reads a NoAd, uBlock Origin or AdGuard backup and reports what carries over; `--out` writes a NoAd backup. |
| `export <noad.json> --part <p> [--format json\|text]` | One part of a NoAd backup: `everything`, `lists`, `rules`, `allowlist`, `denylist`, `profiles`. |
| `diagnose` | Node version, list snapshots and their age, the engine build (rules, memory, time), DNR budgets, regex checks, the built extensions. |

Lists for `test-url`: the bundled lists of a mode (`--mode`, default Medium),
bundled list ids (`--lists`), list files (`--list`), or the lists and My
filters of a NoAd backup (`--backup`). The bundled lists are found next to the
repository (`apps/extension/lists`), or with `--lists-dir` / `NOAD_LISTS_DIR`.

Chromium Standard answers come from NoAd's model of declarativeNetRequest
matching over the rules the build ships. A browser test checks the model
against Chromium's own `testMatchOutcome`. `--no-site-access` models a browser
where NoAd has no all-sites access (redirect rules do not apply).

Exit codes: 0 ok, 1 problems found, 2 usage error. The CLI reads local files
only; it makes no network requests.
