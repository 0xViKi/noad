export { BRANDS, type Brand, PHISHING_KEYWORDS } from './brands.ts';
export { allConfusable, skeleton } from './confusables.ts';
export { analyzeDownload, DANGEROUS_EXTENSIONS, type DownloadFacts } from './downloads.ts';
export { analyzeHostname, editDistance, type HostnameAnalysis } from './hostname.ts';
export { analyzeLogin, type LoginFacts, type LoginForm } from './login.ts';
export { decodePunycode, hostnameToUnicode } from './punycode.ts';
export { analyzeRedirects, type RedirectAnalysis, SHORTENERS } from './redirects.ts';
export { isSuspiciousMix, labelScripts, type Script } from './scripts.ts';
export { GRADE_BOUNDS, privacyScore, SCORE_WEIGHTS, type ScoreInputs } from './score.ts';
export {
  auditExtension,
  auditExtensions,
  type ExtensionAudit,
  type ExtensionFacts,
  type ExtensionRisk,
} from './extensions.ts';
