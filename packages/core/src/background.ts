import type { BuildTarget } from '@noad/shared-types';
import {
  listenForRpc,
  probeCapabilities,
  type ExtensionApi,
  type RpcHandlers,
  type UserAgentEnv,
} from '@noad/browser-adapters';
import type { ConfigRepository } from '@noad/storage';

export const ONBOARDING_PAGE = 'onboarding.html';

export interface BackgroundDeps {
  api: ExtensionApi;
  target: BuildTarget;
  config: ConfigRepository;
  env: UserAgentEnv;
}

export function createRpcHandlers({ api, target, config, env }: BackgroundDeps): RpcHandlers {
  return {
    'system.ping': () => ({ pong: true, time: Date.now() }),
    // Probed on every call: permissions can change at any time from browser UI.
    'capabilities.get': () => probeCapabilities({ api, target, env }),
    'config.get': async () => {
      const { config: current, diagnostics } = await config.load();
      return { config: current, diagnostics };
    },
    'config.update': (patch) => config.update(patch),
    'onboarding.complete': () => config.markOnboardingComplete(),
  };
}

/**
 * Wires the background context. All event listeners are registered
 * synchronously, before any await, so that a service worker / event page woken
 * by an event still receives it.
 */
export function startBackground(deps: BackgroundDeps): void {
  listenForRpc(deps.api, createRpcHandlers(deps));
  deps.api.runtime.onInstalled.addListener((details) => {
    if (details.reason !== 'install') return;
    void deps.config.load().then(({ config }) => {
      if (config.onboarding.completedAt === null) {
        return deps.api.tabs.create({ url: deps.api.runtime.getURL(ONBOARDING_PAGE) });
      }
      return undefined;
    });
  });
  // Warm the config so the first RPC doesn't pay for migration.
  void deps.config.load();
}
