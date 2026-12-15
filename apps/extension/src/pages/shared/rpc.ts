import { useCallback, useEffect, useState } from 'react';
import { createRpcClient, getExtensionApi, type RpcClient } from '@noad/browser-adapters';
import type { RpcMethod, RpcResult } from '@noad/shared-types';

export const api = getExtensionApi();
export const rpc: RpcClient = createRpcClient(api);

export type Query<T> =
  { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T };

/** Calls a parameterless RPC method and exposes its state plus a refresh function. */
export function useRpcQuery<M extends RpcMethod>(method: M): [Query<RpcResult<M>>, () => void] {
  const [state, setState] = useState<Query<RpcResult<M>>>({ status: 'loading' });
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let cancelled = false;
    (rpc.call as (m: M) => Promise<RpcResult<M>>)(method).then(
      (data) => !cancelled && setState({ status: 'ready', data }),
      (error: unknown) =>
        !cancelled &&
        setState({ status: 'error', message: error instanceof Error ? error.message : String(error) }),
    );
    return () => {
      cancelled = true;
    };
  }, [method, nonce]);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  return [state, refresh];
}
