import {
  loadSettings,
  normalizeSiteSettings,
  saveSettings,
  type StorageAreaLike,
} from '@/core/settings';
import type { SiteDefinition, SiteId } from '@/shared/types';
import { SITE_DEFINITIONS } from '@/shared/sites';

export interface PermissionsApiLike {
  contains(permissions: { origins: string[] }): Promise<boolean>;
  request(permissions: { origins: string[] }): Promise<boolean>;
  remove(permissions: { origins: string[] }): Promise<boolean>;
  getAll(): Promise<{ origins?: string[] }>;
}

export interface TabsApiLike {
  query(queryInfo: Record<string, unknown>): Promise<Array<{ id?: number }>>;
  sendMessage(tabId: number, message: unknown): Promise<unknown>;
}

export interface ScriptingApiLike {
  getRegisteredContentScripts(): Promise<Array<{ id: string }>>;
  unregisterContentScripts(options: { ids: string[] }): Promise<void>;
}

export interface PermissionLifecycleDeps {
  permissions: PermissionsApiLike;
  storage: StorageAreaLike;
  tabs: TabsApiLike;
}

/**
 * Match patterns shipped by v0.1.0-rc.1 through v0.3.0-rc.1. A user who
 * granted these keeps working access after the scope narrowing: the browser
 * itself treats a broader granted pattern as covering narrower ones, and the
 * helpers below apply the same semantics to string-based mapping.
 */
export const LEGACY_WILDCARD_PATTERNS: readonly string[] = Object.freeze([
  '*://*.zhihu.com/*',
  '*://*.xiaohongshu.com/*',
  '*://*.douyin.com/*',
  '*://*.bilibili.com/*',
  '*://*.weibo.com/*',
]);

/** Dynamic content-script ids registered by pre-v0.3.0 releases. */
export const LEGACY_SCRIPT_PREFIX = 'wumen-';

interface ParsedPattern {
  scheme: string;
  host: string;
  path: string;
}

function parseMatchPattern(pattern: string): ParsedPattern | null {
  const match = /^(\*|https?):\/\/([^/]+)(\/.*)$/.exec(pattern.trim());
  if (!match) {
    return null;
  }
  const scheme = match[1];
  const host = match[2];
  const path = match[3];
  if (!scheme || !host || !path) {
    return null;
  }
  return { scheme, host: host.toLowerCase(), path };
}

function hostCovers(outer: string, inner: string): boolean {
  if (outer === '*') {
    return true;
  }
  if (outer.startsWith('*.')) {
    const base = outer.slice(2);
    return inner === base || inner.endsWith(`.${base}`);
  }
  return outer === inner;
}

/**
 * True when `candidate` grants at least everything `pattern` asks for. Covers
 * the wildcard-to-explicit narrowing: a granted `*://*.zhihu.com/*` covers the
 * current `*://www.zhihu.com/*`.
 */
export function patternCovers(candidate: string, pattern: string): boolean {
  const left = parseMatchPattern(candidate);
  const right = parseMatchPattern(pattern);
  if (!left || !right) {
    return false;
  }
  if (left.scheme !== '*' && left.scheme !== right.scheme) {
    return false;
  }
  if (left.path !== '/*' && left.path !== right.path) {
    return false;
  }
  return hostCovers(left.host, right.host);
}

function patternsFor(site: SiteDefinition): string[] {
  return [...site.matchPatterns];
}

export async function hasSitePermission(
  api: PermissionsApiLike,
  site: SiteDefinition,
): Promise<boolean> {
  try {
    return await api.contains({ origins: patternsFor(site) });
  } catch {
    return false;
  }
}

export async function requestSitePermission(
  api: PermissionsApiLike,
  site: SiteDefinition,
): Promise<boolean> {
  try {
    return await api.request({ origins: patternsFor(site) });
  } catch {
    return false;
  }
}

export async function removeSitePermission(
  api: PermissionsApiLike,
  site: SiteDefinition,
): Promise<boolean> {
  try {
    return await api.remove({ origins: patternsFor(site) });
  } catch {
    return false;
  }
}

export async function getGrantedSiteIds(api: PermissionsApiLike): Promise<SiteId[]> {
  let origins: string[] = [];
  try {
    const all = await api.getAll();
    origins = all.origins ?? [];
  } catch {
    return [];
  }
  return siteIdsForGrantedOrigins(origins);
}

/** A site counts as granted when every current pattern is covered by the grant. */
export function siteIdsForGrantedOrigins(origins: readonly string[]): SiteId[] {
  return SITE_DEFINITIONS.filter((site) =>
    site.matchPatterns.every((pattern) =>
      origins.some((candidate) => patternCovers(candidate, pattern)),
    ),
  ).map((site) => site.id);
}

/**
 * Sites whose access is affected by the given removed origins, including the
 * legacy wildcard patterns: revoking a pre-narrowing wildcard affects the
 * narrowed site even though the exact strings no longer match.
 */
export function siteIdsForOrigins(origins: readonly string[]): SiteId[] {
  return SITE_DEFINITIONS.filter((site) =>
    site.matchPatterns.some((pattern) =>
      origins.some((removed) => patternCovers(removed, pattern)),
    ),
  ).map((site) => site.id);
}

/**
 * Removes dynamic content scripts registered by pre-v0.3.0 releases. Their
 * match patterns are broader than the reviewed manifest scope, so they must
 * not keep injecting after an upgrade to the static, narrowed content script.
 */
export async function cleanupLegacyRegisteredScripts(api: ScriptingApiLike): Promise<number> {
  let registered: Array<{ id: string }>;
  try {
    registered = await api.getRegisteredContentScripts();
  } catch {
    return 0;
  }
  const ids = registered
    .map((script) => script.id)
    .filter((id) => typeof id === 'string' && id.startsWith(LEGACY_SCRIPT_PREFIX));
  if (ids.length === 0) {
    return 0;
  }
  try {
    await api.unregisterContentScripts({ ids });
    return ids.length;
  } catch {
    return 0;
  }
}

async function notifyTabsSiteDisabled(siteId: SiteId, tabs: TabsApiLike): Promise<void> {
  let tabIds: number[] = [];
  try {
    const openTabs = await tabs.query({});
    tabIds = openTabs
      .map((tab) => tab.id)
      .filter((tabId): tabId is number => typeof tabId === 'number');
  } catch {
    return;
  }

  await Promise.all(
    tabIds.map(async (tabId) => {
      try {
        await tabs.sendMessage(tabId, { type: 'wumen:site-disabled', siteId });
      } catch {
        // Tabs without a Wumen runtime (or without host access) cannot receive it.
      }
    }),
  );
}

/**
 * Explicitly disables the given sites and tells every open tab to dispose its
 * runtime. A disabled entry is written even when no settings existed, so a
 * later re-grant cannot silently re-enable the site through the default.
 */
export async function disableSites(
  siteIds: readonly SiteId[],
  deps: PermissionLifecycleDeps,
): Promise<SiteId[]> {
  if (siteIds.length === 0) {
    return [];
  }

  const settings = await loadSettings(deps.storage);
  const targets = [...new Set(siteIds)];
  let changed = false;
  for (const siteId of targets) {
    const current = normalizeSiteSettings(settings.sites[siteId]);
    if (current.enabled) {
      settings.sites[siteId] = { ...current, enabled: false };
      changed = true;
    } else if (!settings.sites[siteId]) {
      settings.sites[siteId] = { ...current, enabled: false };
      changed = true;
    }
  }
  if (changed) {
    await saveSettings(deps.storage, settings);
  }

  for (const siteId of targets) {
    await notifyTabsSiteDisabled(siteId, deps.tabs);
  }
  return targets;
}

async function stillGranted(
  permissions: PermissionsApiLike,
  site: SiteDefinition,
): Promise<boolean> {
  try {
    return await permissions.contains({ origins: [...site.matchPatterns] });
  } catch {
    // A transient permissions API failure must not revoke a working site.
    return true;
  }
}

/** Handles `permissions.onRemoved`; unrelated origins are ignored. */
export async function disableSitesForRemovedOrigins(
  removedOrigins: readonly string[],
  deps: PermissionLifecycleDeps,
): Promise<SiteId[]> {
  const candidates = siteIdsForOrigins([...removedOrigins]);
  const revoked: SiteId[] = [];
  for (const siteId of candidates) {
    const site = SITE_DEFINITIONS.find((candidate) => candidate.id === siteId);
    if (!site) {
      continue;
    }
    if (!(await stillGranted(deps.permissions, site))) {
      revoked.push(siteId);
    }
  }
  return disableSites(revoked, deps);
}

/**
 * Repairs state after the browser restarted with a permission removed outside
 * the extension, or after settings changed while no worker was alive. Only
 * sites with an explicit enabled record are inspected, so a fresh install is
 * never touched.
 */
export async function reconcileSettingsWithPermissions(
  deps: PermissionLifecycleDeps,
): Promise<SiteId[]> {
  const settings = await loadSettings(deps.storage);
  const revoked: SiteId[] = [];
  for (const site of SITE_DEFINITIONS) {
    if (settings.sites[site.id]?.enabled !== true) {
      continue;
    }
    if (!(await stillGranted(deps.permissions, site))) {
      revoked.push(site.id);
    }
  }

  return disableSites(revoked, deps);
}
