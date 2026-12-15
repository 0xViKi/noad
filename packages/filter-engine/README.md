# @noad/filter-engine

In-memory reference matcher: hostname table, token index (rarest bounded token per rule), initiator-domain buckets, precedence tiers 3–8 and explanation traces (`decidedBy` plus every `overridden` match). Pure.

Used directly by the webRequest backends (Firefox, Chromium Full) and by the simulator on Chromium Standard; the DNR compiler is tested against it.

Also answers `$redirect`/`$redirect-rule`, `$removeparam`, `$csp` and cosmetic exemptions (`$elemhide`, `$generichide`, `$specifichide`, `$document`).

Measured (Node 22, container, December 2026): EasyList + EasyPrivacy + uBO filters + uBO Privacy + AdGuard Base = 194k network rules; index build about 0.6 s; about 23 µs per request on 50,000 synthetic requests. Snapshots: not implemented; the index is rebuilt from IR.
