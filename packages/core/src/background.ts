import type { BuildTarget, ProtectionState } from '@noad/shared-types';
import {
  listenForRpc,
  probeCapabilities,
  type EnforcementBackend,
  type ExtensionApi,
  type RpcHandlers,
  type UserAgentEnv,
} from '@noad/browser-adapters';
import type { ConfigRepository } from '@noad/storage';
import type { StatsRecorder } from './stats.ts';

export const ONBOARDING_PAGE = 'onboarding.html';

export interface BackgroundDeps {
  api: ExtensionApi;
  target: BuildTarget;
  config: ConfigRepository;
  env: UserAgentEnv;
  /** Created synchronously by the caller (webRequest listeners must exist before any await). */
  backend: EnforcementBackend;
  stats: StatsRecorder;
}

/** Applies stored protection settings to the backend; serialised so the last change wins. */
export class ProtectionController {
  readonly #deps: Pick<BackgroundDeps, 'config' | 'backend'>;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(deps: Pick<BackgroundDeps, 'config' | 'backend'>) {
    this.#deps = deps;
  }

  sync(): Promise<void> {
    const run = this.#queue.then(async () => {
      const { config } = await this.#deps.config.load();
      await this.#deps.backend.apply(config.protection);
    });
    this.#queue = run.catch(() => undefined);
    return run;
  }

  async state(): Promise<ProtectionState> {
    const { config } = await this.#deps.config.load();
    return { settings: config.protection, backend: this.#deps.backend.status() };
  }

  /** Persists a change, then enforces it. The state reflects any backend error. */
  async change(write: () => Promise<unknown>): Promise<ProtectionState> {
    await write();
    await this.sync().catch(() => undefined);
    return this.state();
  }
}

export function createRpcHandlers(deps: BackgroundDeps, protection: ProtectionController): RpcHandlers {
  const { api, target, config, env, stats } = deps;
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
    'protection.get': () => protection.state(),
    'protection.update': (patch) => protection.change(() => config.updateProtection(patch)),
    'protection.pauseSite': ({ hostname, paused }) =>
      protection.change(() => config.setSitePaused(hostname, paused)),
    'stats.summary': (params) => stats.summary(params?.tabId),
    'stats.overview': () => stats.overview(),
    'stats.clear': () => stats.clear(),
  };
}

/**
 * Wires the background context. All event listeners are registered
 * synchronously, before any await, so that a service worker / event page woken
 * by an event still receives it.
 */
export function startBackground(deps: BackgroundDeps): ProtectionController {
  const protection = new ProtectionController(deps);
  listenForRpc(deps.api, createRpcHandlers(deps, protection));
  deps.api.runtime.onInstalled.addListener((details) => {
    if (details.reason !== 'install') return;
    void deps.config.load().then(({ config }) => {
      if (config.onboarding.completedAt === null) {
        return deps.api.tabs.create({ url: deps.api.runtime.getURL(ONBOARDING_PAGE) });
      }
      return undefined;
    });
  });
  // Page counters follow page loads; closed tabs are forgotten.
  deps.api.tabs.onUpdated?.addListener((tabId, change) => {
    if (change.status === 'loading') deps.stats.resetTab(tabId);
  });
  deps.api.tabs.onRemoved?.addListener((tabId) => deps.stats.removeTab(tabId));
  // Enforce stored settings now (also migrates and warms the config).
  void protection.sync().catch(() => undefined);
  return protection;
}
