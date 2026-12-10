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

export interface PermissionLifecycleDeps {
  permissions: PermissionsApiLike;
  storage: StorageAreaLike;
  tabs: TabsApiLike;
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

  const granted = new Set(origins);
  return SITE_DEFINITIONS.filter((site) =>
    site.matchPatterns.some((pattern) => granted.has(pattern)),
  ).map((site) => site.id);
}

export function siteIdsForOrigins(origins: string[]): SiteId[] {
  const granted = new Set(origins);
  return SITE_DEFINITIONS.filter((site) =>
    site.matchPatterns.some((pattern) => granted.has(pattern)),
  ).map((site) => site.id);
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
 * the extension, or after settings changed while no worker was alive.
 */
export async function reconcileSettingsWithPermissions(
  deps: PermissionLifecycleDeps,
): Promise<SiteId[]> {
  let origins: string[];
  try {
    origins = (await deps.permissions.getAll()).origins ?? [];
  } catch {
    return [];
  }
  const granted = new Set(origins);
  const settings = await loadSettings(deps.storage);
  const revoked = SITE_DEFINITIONS.filter((site) => {
    if (settings.sites[site.id]?.enabled !== true) {
      return false;
    }
    return !site.matchPatterns.some((pattern) => granted.has(pattern));
  }).map((site) => site.id);

  return disableSites(revoked, deps);
}
