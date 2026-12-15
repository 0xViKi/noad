import * as v from 'valibot';
import type { CapabilityReport } from './capabilities.ts';
import { ConfigPatchSchema, HostnameSchema, ProtectionPatchSchema, type Config } from './config.ts';
import type { ProtectionState } from './protection.ts';
import type { StatsOverview, StatsSummary } from './stats.ts';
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
export const RPC_METHODS = {
  'system.ping': { params: NoParams, allowedFrom: ['extension-page', 'content-script'] },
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
