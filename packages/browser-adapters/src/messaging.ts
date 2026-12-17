import { debugLog, errorMessage } from './debug-log.ts';
import * as v from 'valibot';
import {
  RPC_METHODS,
  RpcRequestSchema,
  isRpcMethod,
  type DiagnosticCode,
  type RpcMethod,
  type RpcParams,
  type RpcResponse,
  type RpcResult,
  type SenderContext,
} from '@noad/shared-types';
import type { ExtensionApi, MessageSender, OnMessageListener } from './api.ts';

export interface RpcCallContext {
  sender: SenderContext;
  tabId: number | undefined;
  frameId: number | undefined;
  /** Browser-provided URL of the calling document. */
  url: string | undefined;
  /** Browser-provided URL of the sender's tab (its top-level page), for content scripts. */
  tabUrl?: string | undefined;
}

export type RpcHandlers = {
  [M in RpcMethod]: (
    params: v.InferOutput<(typeof RPC_METHODS)[M]['params']>,
    ctx: RpcCallContext,
  ) => Promise<RpcResult<M>> | RpcResult<M>;
};

/**
 * Classifies a message sender using only browser-provided fields.
 *
 * SECURITY: `sender.url` and `sender.id` are set by the browser, not by the
 * sending script, so a compromised web page cannot claim to be an extension
 * page. Anything that is neither our extension origin nor a tab-hosted
 * content script is rejected.
 */
export function classifySender(api: ExtensionApi, sender: MessageSender): SenderContext | null {
  if (sender.id !== api.runtime.id) return null;
  const extensionOrigin = api.runtime.getURL('');
  if (typeof sender.url === 'string' && sender.url.startsWith(extensionOrigin)) {
    // Framed by a web page (the picker UI): any page can frame a web-accessible
    // extension page, so it gets only the picker's token-checked methods.
    const framed =
      sender.tab !== undefined &&
      sender.frameId !== undefined &&
      sender.frameId !== 0 &&
      !(sender.tab.url ?? '').startsWith(extensionOrigin);
    return framed ? 'embedded-page' : 'extension-page';
  }
  if (sender.tab !== undefined) return 'content-script';
  return null;
}

function fail(code: DiagnosticCode, message: string): RpcResponse {
  return { ok: false, error: { code, message } };
}

function isNoadMessage(raw: unknown): boolean {
  return typeof raw === 'object' && raw !== null && (raw as { noad?: unknown }).noad === 1;
}

/** Validates and dispatches one request. Exported for tests; production code uses `listenForRpc`. */
export async function dispatchRpc(
  api: ExtensionApi,
  handlers: RpcHandlers,
  raw: unknown,
  sender: MessageSender,
): Promise<RpcResponse> {
  const envelope = v.safeParse(RpcRequestSchema, raw);
  if (!envelope.success) return fail('NOAD-R002', 'Malformed request envelope.');
  const { method, params } = envelope.output;
  if (!isRpcMethod(method)) return fail('NOAD-R001', `Unknown method "${method}".`);

  const context = classifySender(api, sender);
  const spec = RPC_METHODS[method];
  if (context === null || !(spec.allowedFrom as readonly SenderContext[]).includes(context)) {
    return fail('NOAD-R003', `"${method}" is not allowed from this sender.`);
  }

  const parsed = v.safeParse(spec.params, params);
  if (!parsed.success) {
    const summary = parsed.issues
      .slice(0, 3)
      .map((i) => `${v.getDotPath(i) ?? '(root)'}: ${i.message}`)
      .join('; ');
    return fail('NOAD-R002', `Invalid params for "${method}": ${summary}`);
  }

  const ctx: RpcCallContext = {
    sender: context,
    tabId: sender.tab?.id,
    frameId: sender.frameId,
    url: sender.url,
    tabUrl: sender.tab?.url,
  };
  try {
    const handler = handlers[method] as (p: unknown, c: RpcCallContext) => unknown;
    const result: unknown = await handler(parsed.output, ctx);
    return { ok: true, result };
  } catch (error) {
    // Only the message is returned; stacks stay in the background console.
    console.error(`NoAd: RPC handler "${method}" failed`, error);
    debugLog.add('error', `rpc:${method}`, errorMessage(error));
    return fail('NOAD-R004', error instanceof Error ? error.message : 'Handler failed.');
  }
}

/** Registers the RPC server on `runtime.onMessage`. Returns an unsubscribe function. */
export function listenForRpc(api: ExtensionApi, handlers: RpcHandlers): () => void {
  const listener: OnMessageListener = (message, sender, sendResponse) => {
    if (!isNoadMessage(message)) return false; // not ours; let other listeners respond
    void dispatchRpc(api, handlers, message, sender).then(sendResponse);
    return true; // keep the channel open for the async response
  };
  api.runtime.onMessage.addListener(listener);
  return () => api.runtime.onMessage.removeListener(listener);
}

export class RpcError extends Error {
  readonly code: DiagnosticCode | 'NOAD-R000';
  constructor(code: DiagnosticCode | 'NOAD-R000', message: string) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
  }
}

export interface RpcClient {
  call<M extends RpcMethod>(
    method: M,
    ...params: undefined extends RpcParams<M> ? [RpcParams<M>?] : [RpcParams<M>]
  ): Promise<RpcResult<M>>;
}

export function createRpcClient(api: ExtensionApi): RpcClient {
  return {
    async call(method, params?) {
      const response = (await api.runtime.sendMessage({ noad: 1, method, params })) as
        RpcResponse | undefined;
      if (response === undefined || typeof response !== 'object') {
        throw new RpcError('NOAD-R000', 'No response from the background (it may be restarting).');
      }
      if (!response.ok) throw new RpcError(response.error.code, response.error.message);
      return response.result as never;
    },
  };
}
