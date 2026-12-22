# Filter syntax supported by NoAd

This page lists what `@noad/rule-parser` understands. It is the parser's contract: if a form is not listed as supported, the rule is **dropped with a diagnostic**. NoAd never keeps a rule after ignoring an option, because ignoring a narrowing option (such as `$domain=`) would make the rule block far more than its author meant.

"Parsed" means the rule becomes IR. Whether a parsed rule is *enforced* depends on the backend (DNR, webRequest) and is reported by the compiler (Phase 3.4) and the capability report.

## List formats

Detected from up to 500 non-comment lines (90% threshold), or forced by the catalogue entry.

| Format | Example | Result |
|---|---|---|
| Adblock (ABP / uBO / AdGuard) | `\|\|ads.example^$script` | network and cosmetic rules |
| Hosts file | `0.0.0.0 ads.example tracker.example # note` | `\|\|host^` for each name; `localhost` and friends ignored. Accepted IPs: `0.0.0.0`, `127.0.0.1`, `0`, `::`, `::1`, `255.255.255.255`, `fe80::1%lo0` |
| Domain list | `ads.example` | `\|\|host^` |

Hosts-style lines are also accepted inside adblock lists. A UTF-8 BOM and any line ending are accepted. Lines over 65,536 characters are dropped (NOAD-P012); the longest real rule in the bundled lists is about 17,500.

Metadata read from comments in the first 100 lines: `Title`, `Homepage`, `License`/`Licence`, `Version`, `Last modified`/`Updated`, `Expires` (`N days` or `N hours`, clamped to 1 hour–14 days).

## Preprocessor

`!#if expr`, `!#else`, `!#endif`, nested. Expressions use `!`, `&&`, `||` and parentheses. Unknown tokens are false (as in uBO and AdGuard). Tokens NoAd sets:

| Token | Chromium Standard (DNR) | Chromium Full / Firefox (webRequest) |
|---|---|---|
| `ext_ublock` | true | true |
| `ext_ubol`, `env_mv3` | true | false |
| `env_chromium` / `env_firefox` | by browser | by browser |
| `cap_html_filtering` | false | Firefox only |
| `cap_user_stylesheet` | true | true |
| `env_mobile`, `env_safari`, `env_edge`, `cap_ipaddress`, `adguard*` | false | false |

`!#include name.txt` is recorded for the list manager to fetch only when it is a relative path in the list's own directory (no `..`, no scheme). Anything else: NOAD-P007.

## Network filters

### Patterns

| Form | Meaning |
|---|---|
| `\|\|example.com^` | hostname and subdomains; **strict blocking**: without type or `$domain` options it also blocks navigation to the site (as uBO and hosts files do) |
| `\|\|example.com/path` | hostname-anchored wildcard |
| `\|https://x` / `x\|` | start / end anchor |
| `*` and `^` | any sequence / separator |
| `/regex/` | JavaScript regex, at most 1,024 characters, validated (NOAD-P004). Regexes with nested unbounded quantifiers and no delimiter, such as `(a+)+` or `(\w+\s?)*`, are dropped as a catastrophic-backtracking risk. None of the bundled lists' 412 regexes is affected. |
| `@@` | exception |

Case-insensitive unless `$match-case`. Internationalised hostnames are converted to punycode. Leading and trailing `*` are removed. A rule matching everything with no narrowing option is dropped (NOAD-P005).

Rules without a type option apply to every type except top-level documents, except pure `||host^` rules (above).

### Options

| Option | Aliases | Notes |
|---|---|---|
| `script`, `image`, `stylesheet`, `object`, `xmlhttprequest`, `subdocument`, `ping`, `media`, `font`, `websocket`, `other`, `document` | `css`, `object-subrequest`, `xhr`, `frame`, `beacon`, `doc` | `~type` negates. No type left: NOAD-P006 |
| `all` | | every type |
| `third-party`, `first-party` | `3p`, `1p`, `~third-party` | |
| `strict3p`, `strict1p` | | **approximated** as `3p`/`1p` (NOAD-P010) |
| `domain=` | `from=` | `a.com\|~b.a.com\|example.*` |
| `to=` | | request hostname conditions |
| `denyallow=` | | hostnames the rule does not apply to |
| `method=` | | `get\|~post`; standard HTTP methods only |
| `important` | | |
| `match-case` | | |
| `badfilter` | | cancels the identical rule (exact match; uBO's domain-subset form is not implemented) |
| `document` on `@@` | | allow everything on matching pages |
| `elemhide`, `generichide`, `specifichide` on `@@` | `ehide`, `ghide`, `shide` | cosmetic exemptions |
| `redirect=`, `redirect-rule=` | `empty`, `mp4` | `name:priority` accepted, priority ignored. Valueless form allowed on exceptions (disables redirects) |
| `rewrite=abp-resource:…` | | mapped to the equivalent redirect resource |
| `removeparam` | `queryprune` | name, `/regex/flags`, or no value (all). Without a type option: documents and frames only. Inverted `~name` is not supported |
| `csp=` | | documents and frames unless typed; valueless on exceptions only |
| `urlskip=` | | top-level pages only. Steps as uBO: `?name`, `&i`, `#`, `/regex/`, `+https`, `-base64`, `-safebase64`, `-uricomponent`, `-blocked`. The result must be an `http(s)` address. **Only from uBO lists and NoAd's own lists** (as uBO, which trusts it only from its own lists); from other lists the rule is dropped (NOAD-K001 on Chromium, ignored by the engine). Valueless on exceptions only (`@@…$urlskip` turns skipping off for the address). Chromium: needs all-sites access; the link goes through NoAd's skip page, see USER_GUIDE |
| `_`, `___`, `noop`, `reason=` | | no effect on matching |

### Recognised but not supported (rule dropped, NOAD-P002)

`popunder`, `webrtc`, `inline-script`, `inline-font` (negated forms are accepted and ignored), `genericblock`, `header`, `permissions`, `replace`, `urltransform`, `uritransform`, `cookie`, `jsonprune`, `hls`, `stealth`, `content`, `extension`, `jsinject`, `network`, `app`, `urlblock`, `cname`, `ipaddress`, `sitekey`, `referrerpolicy`, `removeheader`, regex values in `domain=`/`to=`.

`$popup` is supported (since the pop-up blocking change): a new tab or window that a page opens
to a matching address is closed, on every build (Chromium Standard too: the rules travel with the
list's cosmetic bundle, not as DNR rules). The opener is the initiator, so `$domain=`, `$3p` and
`$1p` work. `$all` includes `popup`, as in uBlock Origin. `$popunder` (closing the opener's tab
instead) is not supported. The parse statistics below were measured before `$popup` support.

Any other option: NOAD-P001.

## Cosmetic filters

Domain prefix: comma-separated hostnames, `~` exclusions, `example.*` entities. No prefix means generic.

| Separator | Kind |
|---|---|
| `##` / `#@#` | hide; `procedural` if it uses `:has-text()`, `:upward()`, `:xpath()`, `:matches-css()`, `:-abp-*` and similar; `style` for `:style(…)` or `selector { declarations }`; `remove` for `:remove()` |
| `##+js(…)` | scriptlet (uBO) |
| `##^…` | HTML filtering (uBO); not generic; `^responseheader()` unsupported |
| `#?#` | procedural (AdGuard extended CSS) |
| `#$#`, `#$?#` | style (AdGuard `selector { … }`). ABP snippets in `#$#` are unsupported (NOAD-P002) |
| `#%#//scriptlet(…)` | scriptlet (AdGuard) |
| `#%#` anything else | **refused**: NoAd never runs arbitrary JavaScript from lists (NOAD-P002) |
| `$$` / `$@$` | HTML filtering (AdGuard) |
| `[$…]` modifiers | unsupported (NOAD-P002) |

Safety: a plain selector containing `{` or `}` outside quoted strings is refused (NOAD-P009), unless the whole body is one `selector { declarations }` style rule, so a rule cannot inject arbitrary CSS. Selectors are fully validated in the cosmetic engine (Phase 5).

## Measured on real lists

Parsed in Node 22 on the CI-class container, December 2026 snapshots:

| List | Lines | Network | Cosmetic | Dropped | Time |
|---|---:|---:|---:|---:|---:|
| EasyList | 81,937 | 53,964 | 24,919 | 2,775 (all but 8 are `$popup`) | 122 ms |
| EasyPrivacy | 57,851 | 57,017 | 52 | 1 | 84 ms |
| uBlock filters | 10,496 | 1,644 | 4,140 | 31 | 20 ms |
| uBlock Privacy | 3,447 | 1,201 | 318 | 27 | 6 ms |
| AdGuard Base | 169,621 | 80,129 | 58,044 | 5,724 (mostly `$popup`, `$stealth`, `$replace`) | 357 ms |
| StevenBlack hosts | 97,589 | 90,754 | 0 | 5 (IPv6 multicast entries) | 139 ms |

## Diagnostic codes

| Code | Meaning |
|---|---|
| NOAD-P001 | unknown option |
| NOAD-P002 | recognised but unsupported |
| NOAD-P003 | invalid option value |
| NOAD-P004 | invalid regex, or a catastrophic-backtracking risk |
| NOAD-P005 | matches everything |
| NOAD-P006 | no resource type left |
| NOAD-P007 | `!#include` path not allowed |
| NOAD-P008 | malformed directive |
| NOAD-P009 | malformed cosmetic rule |
| NOAD-P010 | partially supported option, rule kept |
| NOAD-P011 | invalid hostname |
| NOAD-P012 | line too long |

## Chromium Standard: what reaches declarativeNetRequest

`@noad/rule-compiler` turns IR into DNR rules. Priority bands follow [ARCHITECTURE §5.4](ARCHITECTURE.md): user exception 6000, user block 5000, important exception 4000, important block 3000, exception 2000, block 1000. `$redirect` sits at band + 100, so it beats a plain block in the same tier. Modifiers (`$removeparam`, `$csp`) sit at band − 100.

| IR | DNR |
|---|---|
| `\|\|host^` rules with identical options | packed into one rule with `requestDomains` (up to 10,000 hosts per rule) |
| wildcard pattern | `urlFilter` (same syntax); `isUrlFilterCaseSensitive` only with `$match-case` |
| `/regex/` | `regexFilter`, counted against the 1,000-regex budget |
| `$domain=` | `initiatorDomains` / `excludedInitiatorDomains`; on document requests, `requestDomains` (ABP meaning) |
| `$to=`, `$denyallow=` | `requestDomains` / `excludedRequestDomains` |
| `$3p` / `$1p` | `domainType` |
| `$method=` | `requestMethods` / `excludedRequestMethods` |
| `@@…$document` | `allowAllRequests` on frames |
| `$redirect=` | `redirect.extensionPath` when the resource is bundled; otherwise block (NOAD-K007) |
| `$removeparam=name` / bare | `queryTransform.removeParams` / empty query |
| `$csp=` | `modifyHeaders` append `Content-Security-Policy` |
| `example.*` entities | expanded to 75 common suffixes (NOAD-K006) |

Not expressible, so not enforced on Chromium Standard (reported, never weakened): `$redirect-rule`, `$removeparam=/regex/`, modifier exceptions (`@@…$removeparam`, `@@…$csp`, `@@…$redirect`), `$to=` on a `||host^` rule, regexes with lookaround or backreferences (NOAD-K002), and non-ASCII URL filters (NOAD-K003). Known difference: a plain `@@` exception at a higher priority also switches off modifiers in DNR, where the engine keeps them.

Chromium also rejects some valid RE2 regexes for exceeding a 2 KB compiled-memory limit (typically large counted repetitions such as `.{100,}`), and one such rule makes a whole `updateDynamicRules` call fail. The compiler therefore takes browser verdicts from `isRegexSupported` (`regexVerdict` option, `regexesToCheck()` helper).

Measured in Chromium 158 (Chrome for Testing, Linux), December 2026 list snapshots, each list loaded alone as dynamic rules after the regex check:

| List | DNR rules | Hostnames packed | Regexes rejected by Chromium | Not enforced (other) | Accepted |
|---|---:|---:|---:|---:|---|
| EasyList | 3,818 | 50,143 | 14 | 1 | yes |
| EasyPrivacy | 9,383 | 47,828 | 1 | 1 | yes |
| uBlock filters | 1,032 | 244 | 0 | 77 | yes |
| uBlock Privacy | 1,084 | 155 | 7 | 13 | yes |
| AdGuard Base | 14,141 | 65,012 | 53 | 98 | yes |
| StevenBlack hosts | 10 | 90,754 | 0 | 0 | yes |

Redirect resources are uBlock Origin 1.77.4's (ADR-0013). A redirect naming an unknown resource, or a `trusted-*` one outside uBO's own lists, blocks instead (NOAD-K007). On Chromium Standard, redirects take effect only with all-sites access; without it the same requests are blocked.
