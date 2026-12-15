import { browserStorageArea, getExtensionApi, type UserAgentEnv } from '@noad/browser-adapters';
import { startBackground } from '@noad/core';
import { ConfigRepository } from '@noad/storage';

const api = getExtensionApi();
const uaData = (navigator as Navigator & { userAgentData?: { brands?: UserAgentEnv['brands'] } })
  .userAgentData;
const env: UserAgentEnv = uaData?.brands
  ? { userAgent: navigator.userAgent, brands: uaData.brands }
  : { userAgent: navigator.userAgent };

startBackground({
  api,
  target: __NOAD_TARGET__,
  config: new ConfigRepository(browserStorageArea(api.storage.local)),
  env,
});
