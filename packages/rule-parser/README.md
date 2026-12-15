# @noad/rule-parser

Parses filter text (ABP/uBO/AdGuard, hosts files, domain lists) into IR with per-line diagnostics. Pure; never throws on bad input.

Status: implemented (Phase 3.2). Supported syntax and diagnostic codes: [`docs/FILTER_SYNTAX.md`](../../docs/FILTER_SYNTAX.md).

```ts
import { parseList, defaultPreprocessorEnv } from '@noad/rule-parser';
const result = parseList(text, { listId: 'easylist', layer: 'subscription', env: defaultPreprocessorEnv('chromium', 'dnr') });
```
