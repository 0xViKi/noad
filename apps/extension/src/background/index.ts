import {
  DnrBackend,
  type EnforcementBackend,
  type UserAgentEnv,
  WebRequestBackend,
  browserStorageArea,
  getExtensionApi,
} from '@noad/browser-adapters';
import { startBackground } from '@noad/core';
import { ConfigRepository } from '@noad/storage';

const api = getExtensionApi();
const uaData = (navigator as Navigator & { userAgentData?: { brands?: UserAgentEnv['brands'] } })
  .userAgentData;
const env: UserAgentEnv = uaData?.brands
  ? { userAgent: navigator.userAgent, brands: uaData.brands }
  : { userAgent: navigator.userAgent };

async function loadList(id: string): Promise<string> {
  const res = await fetch(api.runtime.getURL(`lists/${id}.txt`));
  if (!res.ok) throw new Error(`Bundled list "${id}" is missing (HTTP ${res.status}).`);
  return res.text();
}

// Created synchronously: webRequest listeners must exist before the first await.
const target = __NOAD_TARGET__;
const backend: EnforcementBackend =
  target === 'chromium' ? new DnrBackend(api) : new WebRequestBackend({ api, target, loadList });

startBackground({
  api,
  target,
  config: new ConfigRepository(browserStorageArea(api.storage.local)),
  env,
  backend,
});
