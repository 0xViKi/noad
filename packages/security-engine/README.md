# @noad/security-engine

Pure security heuristics. No browser APIs: the extension collects facts and this package judges them.
Every finding has a `code`, a `confidence` (`low`, `medium`, `high`), a plain-language `message` and `evidence`.

| Module | Checks |
|---|---|
| `hostname.ts` | Homographs (confusable skeleton, including `paypa1` and `rn`→`m`), mixed scripts in one label, whole-script confusables, brand + phishing word, brand in the subdomain, typosquats (edit distance), IP hosts, deep subdomains |
| `login.ts` | Password over HTTP, form posting over HTTP, cross-site form action, password on a lookalike or IP host |
| `redirects.ts` | Hop count, cross-site hops, link shorteners, HTTPS→HTTP downgrade, chain ending on a lookalike |
| `downloads.ts` | Program types, double extensions, bidi characters, padded names, MIME mismatch, macro documents, HTTP source, threat-listed host |
| `score.ts` | Privacy score: 100 minus listed deductions, grades A–F, unmeasured inputs named. Method: [`docs/PRIVACY_SCORE.md`](../../docs/PRIVACY_SCORE.md) |
| `punycode.ts`, `scripts.ts`, `confusables.ts` | RFC 3492 decoding, Unicode scripts, a compact skeleton map |

Confidence rules:

- **high**: a strong, specific signal, for example a brand spelled with look-alike letters, or a password form that posts over HTTP.
- **medium**: a signal that is often abuse but has legitimate uses, for example mixed scripts in one label.
- **low**: information only. The UI lists it in details and never shows it as a warning.

Brand names that are common words (`apple`, `office`, `booking`, `chase`…) never produce more than low confidence on their own.

## False-positive corpus

`test-data/legit-domains.txt` holds more than 600 legitimate hostnames: global and regional sites, brand-owned hosts,
names near brands (`applebees.com`, `pineapple.com`, `telegraph.co.uk`) and IDNs (`müller.de`, `россия.рф`, `中国.cn`, `日本語.jp`).
`corpus.test.ts` requires zero medium or high findings and low findings on at most 2% of them.
