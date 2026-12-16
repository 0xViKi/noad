/**
 * Notification-prompt guard (page world, document start). A site that asks
 * to show notifications gets "denied" without a prompt. Sites the user
 * already allowed or blocked keep the answer they have.
 */
import { replaceGetter, replaceMethod } from './native.ts';

(() => {
  const N = (window as { Notification?: { permission: string } }).Notification;
  if (N === undefined || N.permission !== 'default') return;
  const denied = 'denied';
  replaceGetter(N, 'permission', () => denied);
  replaceMethod(
    N,
    'requestPermission',
    () =>
      function requestPermission(...args: unknown[]) {
        const cb = args[0];
        if (typeof cb === 'function') queueMicrotask(() => (cb as (p: string) => void)(denied));
        return Promise.resolve(denied);
      },
  );
  const push = (window as { PushManager?: { prototype: object } }).PushManager?.prototype;
  replaceMethod(
    push,
    'subscribe',
    () =>
      function subscribe() {
        return Promise.reject(new DOMException('Registration failed - permission denied', 'NotAllowedError'));
      },
  );
  replaceMethod(
    push,
    'permissionState',
    () =>
      function permissionState() {
        return Promise.resolve(denied);
      },
  );
  const permissions = (window as { Permissions?: { prototype: object } }).Permissions?.prototype;
  replaceMethod(
    permissions,
    'query',
    (query) =>
      function (this: unknown, ...args: unknown[]) {
        const result = query.apply(this, args) as Promise<object>;
        const name = (args[0] as { name?: unknown } | null)?.name;
        if (name !== 'notifications' && name !== 'push') return result;
        return result.then((status) => {
          try {
            Object.defineProperty(status, 'state', { configurable: true, get: () => denied });
          } catch {
            // keep the real state
          }
          return status;
        });
      },
  );
})();
