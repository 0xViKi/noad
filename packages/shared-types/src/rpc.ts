import * as v from 'valibot';
import type { CapabilityReport } from './capabilities.ts';
import {
  ConfigPatchSchema,
  CustomListSchema,
  HostnameSchema,
  ListIdSchema,
  ListUrlSchema,
  ProtectionPatchSchema,
  type Config,
} from './config.ts';
import type { FrameCosmetics } from './cosmetic.ts';
import type { ProtectionState } from './protection.ts';
import type { StatsOverview, StatsSummary } from './stats.ts';
import type {
  BackupImportPlan,
  BackupImportResult,
  ListIntelligence,
  ListUpdateSummary,
  ListsOverview,
  RuleBudget,
} from './lists.ts';
import type { Diagnostic, DiagnosticCode } from './diagnostics.ts';

/**
 * Where an RPC request comes from. Determined by the *browser-provided*
 * `sender.url`, never by anything in the message body (ARCHITECTURE §4).
 *
 * - `extension-page`: popup, dashboard, onboarding, picker UI iframe (extension origin).
 * - `content-script`: a script running in a web page's isolated world. Treated as
 *   potentially compromised: it only gets read-only, page-scoped methods.
 */
export type SenderContext = 'extension-page' | 'content-script';

const NoParams = v.optional(v.strictObject({}));

/**
 * The RPC contract. Every method declares its parameter schema (validated at
 * runtime by the server) and which sender contexts may call it.
 */
/** Largest list text accepted from a file import (characters). */
export const MAX_IMPORT_CHARS = 16 * 1024 * 1024;
const ListIdParams = v.strictObject({ id: ListIdSchema });
/** Classes and ids one `cosmetic.generic` call may report. */
export const MAX_GENERIC_KEYS = 1000;

export const RPC_METHODS = {
  'system.ping': { params: NoParams, allowedFrom: ['extension-page', 'content-script'] },
  // Content scripts: page-scoped and read-only. The page is the sender's own frame
  // (tab, frame and URL from the browser), never something the script names.
  'cosmetic.page': { params: NoParams, allowedFrom: ['content-script'] },
  'cosmetic.generic': {
    params: v.strictObject({
      keys: v.pipe(
        v.array(v.pipe(v.string(), v.maxLength(256), v.regex(/^[.#][^\s]+$/))),
        v.maxLength(MAX_GENERIC_KEYS),
      ),
    }),
    allowedFrom: ['content-script'],
  },
  'capabilities.get': { params: NoParams, allowedFrom: ['extension-page'] },
  'config.get': { params: NoParams, allowedFrom: ['extension-page'] },
  'config.update': { params: ConfigPatchSchema, allowedFrom: ['extension-page'] },
  'onboarding.complete': { params: NoParams, allowedFrom: ['extension-page'] },
  'protection.get': { params: NoParams, allowedFrom: ['extension-page'] },
  'protection.update': { params: ProtectionPatchSchema, allowedFrom: ['extension-page'] },
  'protection.pauseSite': {
    params: v.strictObject({ hostname: HostnameSchema, paused: v.boolean() }),
    allowedFrom: ['extension-page'],
  },
  'stats.summary': {
    params: v.optional(v.strictObject({ tabId: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))) })),
    allowedFrom: ['extension-page'],
  },
  'stats.overview': { params: NoParams, allowedFrom: ['extension-page'] },
  'stats.clear': { params: NoParams, allowedFrom: ['extension-page'] },
  'lists.get': { params: NoParams, allowedFrom: ['extension-page'] },
  'lists.update': {
    params: v.optional(v.strictObject({ ids: v.optional(v.pipe(v.array(ListIdSchema), v.maxLength(100))) })),
    allowedFrom: ['extension-page'],
  },
  'lists.rollback': { params: ListIdParams, allowedFrom: ['extension-page'] },
  'lists.acceptHeld': { params: ListIdParams, allowedFrom: ['extension-page'] },
  'lists.discardHeld': { params: ListIdParams, allowedFrom: ['extension-page'] },
  'lists.setEnabled': {
    params: v.strictObject({ id: ListIdSchema, enabled: v.boolean() }),
    allowedFrom: ['extension-page'],
  },
  'lists.setAutoUpdate': {
    params: v.strictObject({ enabled: v.boolean() }),
    allowedFrom: ['extension-page'],
  },
  'lists.addCustom': {
    params: v.strictObject({ title: CustomListSchema.entries.title, url: ListUrlSchema }),
    allowedFrom: ['extension-page'],
  },
  'lists.importCustom': {
    params: v.strictObject({
      title: CustomListSchema.entries.title,
      text: v.pipe(v.string(), v.maxLength(MAX_IMPORT_CHARS)),
    }),
    allowedFrom: ['extension-page'],
  },
  'lists.removeCustom': { params: ListIdParams, allowedFrom: ['extension-page'] },
  'lists.budget': { params: NoParams, allowedFrom: ['extension-page'] },
  'lists.intelligence': { params: NoParams, allowedFrom: ['extension-page'] },
  'backup.preview': {
    params: v.strictObject({ text: v.pipe(v.string(), v.maxLength(MAX_IMPORT_CHARS)) }),
    allowedFrom: ['extension-page'],
  },
  'backup.apply': {
    params: v.strictObject({
      text: v.pipe(v.string(), v.maxLength(MAX_IMPORT_CHARS)),
      choose: v.strictObject({
        lists: v.boolean(),
        customLists: v.pipe(v.array(v.pipe(v.string(), v.maxLength(2048))), v.maxLength(200)),
        userRules: v.boolean(),
        pausedSites: v.boolean(),
      }),
    }),
    allowedFrom: ['extension-page'],
  },
  'config.backups': { params: NoParams, allowedFrom: ['extension-page'] },
  'config.restore': {
    params: v.strictObject({ key: v.pipe(v.string(), v.maxLength(100)) }),
    allowedFrom: ['extension-page'],
  },
} as const satisfies Record<string, { params: v.GenericSchema; allowedFrom: readonly SenderContext[] }>;

export type RpcMethod = keyof typeof RPC_METHODS;

export type RpcParams<M extends RpcMethod> = v.InferInput<(typeof RPC_METHODS)[M]['params']>;

export interface ConfigState {
  config: Config;
  /** Problems found while loading configuration (e.g. a reset after corruption). */
  diagnostics: Diagnostic[];
}

export interface RpcResults {
  'system.ping': { pong: true; time: number };
  'capabilities.get': CapabilityReport;
  'config.get': ConfigState;
  'config.update': Config;
  'onboarding.complete': Config;
  'protection.get': ProtectionState;
  'protection.update': ProtectionState;
  'protection.pauseSite': ProtectionState;
  'stats.summary': StatsSummary;
  'stats.overview': StatsOverview;
  'stats.clear': StatsOverview;
  'lists.get': ListsOverview;
  'lists.update': ListUpdateSummary;
  'lists.rollback': ListsOverview;
  'lists.acceptHeld': ListUpdateSummary;
  'lists.discardHeld': ListsOverview;
  'lists.setEnabled': ListsOverview;
  'lists.setAutoUpdate': ListsOverview;
  'lists.addCustom': ListUpdateSummary;
  'lists.importCustom': ListUpdateSummary;
  'lists.removeCustom': ListsOverview;
  /** Null where enforcement does not use DNR deltas (Firefox). */
  'lists.budget': RuleBudget | null;
  'lists.intelligence': ListIntelligence;
  'cosmetic.page': FrameCosmetics | null;
  'cosmetic.generic': { injected: number };
  'backup.preview': BackupImportPlan;
  'backup.apply': BackupImportResult;
  'config.backups': { key: string; savedAt: number }[];
  'config.restore': ProtectionState;
}

export type RpcResult<M extends RpcMethod> = RpcResults[M];

/** Wire format. The `noad` marker distinguishes our messages from anything else on the runtime channel. */
export const RpcRequestSchema = v.strictObject({
  noad: v.literal(1),
  method: v.pipe(v.string(), v.maxLength(64)),
  params: v.optional(v.unknown()),
});
export type RpcRequest = v.InferOutput<typeof RpcRequestSchema>;

export type RpcResponse =
  { ok: true; result: unknown } | { ok: false; error: { code: DiagnosticCode; message: string } };

export function isRpcMethod(name: string): name is RpcMethod {
  return Object.hasOwn(RPC_METHODS, name);
}
