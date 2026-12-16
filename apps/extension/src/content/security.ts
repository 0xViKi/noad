/**
 * Facts for the site security report, collected by the top frame's content script.
 * Type-only imports: the content script must stay small (no schema library).
 */
import type { AuditedPermission, PermissionStateValue, SecurityFacts } from '@noad/shared-types';

/** Same list as AUDITED_PERMISSIONS in shared-types (checked by a unit test). */
export const PERMISSIONS: readonly AuditedPermission[] = [
  'geolocation',
  'notifications',
  'camera',
  'microphone',
  'clipboard-read',
  'persistent-storage',
  'midi',
  'storage-access',
];
const MAX_HOSTS = 300;
const MAX_FORMS = 20;
const MIXED_SELECTOR =
  'img[src^="http:" i],script[src^="http:" i],iframe[src^="http:" i],video[src^="http:" i],audio[src^="http:" i],source[src^="http:" i],link[rel~="stylesheet"][href^="http:" i],object[data^="http:" i],embed[src^="http:" i]';

/** Password fields, grouped by form. A field outside a form (script-driven login) has no action. */
export function passwordForms(doc: Document): SecurityFacts['forms'] {
  const out: SecurityFacts['forms'] = [];
  const seen = new Set<HTMLFormElement>();
  let loose = false;
  for (const input of doc.querySelectorAll<HTMLInputElement>('input[type="password" i]')) {
    const form = input.form;
    if (form) {
      if (seen.has(form)) continue;
      seen.add(form);
      // An empty or missing action posts to the page itself.
      const raw = form.getAttribute('action');
      out.push({
        action: (raw === null || raw.trim() === '' ? doc.URL : form.action).slice(0, 2048),
        hasPassword: true,
      });
    } else if (!loose) {
      loose = true;
      out.push({ action: null, hasPassword: true });
    }
    if (out.length >= MAX_FORMS) break;
  }
  return out;
}

/** Hostnames of loaded resources (other than the page's own), and how many came over HTTP. */
export function resourceFacts(
  doc: Document,
  resources: readonly { name: string }[],
): Pick<SecurityFacts, 'hosts' | 'mixed'> {
  const page = new URL(doc.URL);
  const hosts = new Set<string>();
  const insecure = new Set<string>();
  for (const r of resources) {
    let u: URL;
    try {
      u = new URL(r.name);
    } catch {
      continue;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
    if (u.hostname !== page.hostname && hosts.size < MAX_HOSTS) hosts.add(u.hostname);
    if (u.protocol === 'http:') insecure.add(u.href);
  }
  // Browsers upgrade or block many HTTP sub-resources, so the markup counts too.
  for (const el of doc.querySelectorAll(MIXED_SELECTOR)) {
    const ref = el.getAttribute('src') ?? el.getAttribute('href') ?? el.getAttribute('data');
    if (ref) insecure.add(ref);
  }
  return { hosts: [...hosts], mixed: page.protocol === 'https:' ? insecure.size : 0 };
}

interface PermissionsLike {
  query(d: { name: string }): Promise<{ state: string }>;
}

/** The site's permission states. A name the browser does not know is "unsupported". */
export async function permissionStates(
  perms: PermissionsLike | undefined,
): Promise<SecurityFacts['permissions']> {
  const out: Partial<Record<AuditedPermission, PermissionStateValue>> = {};
  await Promise.all(
    PERMISSIONS.map(async (name) => {
      try {
        const s = (await perms?.query({ name }))?.state;
        out[name] = s === 'granted' || s === 'denied' || s === 'prompt' ? s : 'unsupported';
      } catch {
        out[name] = 'unsupported';
      }
    }),
  );
  return out;
}

/**
 * Starts the permission queries, then collects the rest synchronously. Returns the synchronous part's
 * cost (main-thread time) and a promise for the facts: waiting for the browser's answers is not page cost.
 */
export function collectSecurityFacts(
  doc: Document,
  win: Window,
): { ms: number; facts: Promise<SecurityFacts> } {
  const permissions = permissionStates(win.navigator.permissions);
  const t = win.performance.now();
  const resources = win.performance.getEntriesByType('resource') as unknown as { name: string }[];
  const sync = { forms: passwordForms(doc), ...resourceFacts(doc, resources) };
  const ms = win.performance.now() - t;
  return { ms, facts: permissions.then((p) => ({ ...sync, permissions: p })) };
}
