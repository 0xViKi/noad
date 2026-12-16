/**
 * Regenerates packages/scriptlets/src/catalog.generated.ts from vendor/ublock/
 * (after `node scripts/update-ubo-resources.ts`). The build writes the
 * injectable files itself (scripts/build-extension.ts).
 *
 *   node scripts/build-scriptlets.ts
 */
import { writeFile } from 'node:fs/promises';
import { catalogModule, generate } from '../packages/scriptlets/src/generate.ts';

const g = await generate('unused');
await writeFile(
  new URL('../packages/scriptlets/src/catalog.generated.ts', import.meta.url),
  catalogModule(g),
);
console.log(
  `uBlock Origin ${g.lock.tag}: ${g.scriptlets.length} scriptlets, ${g.redirects.length} redirect resources`,
);
