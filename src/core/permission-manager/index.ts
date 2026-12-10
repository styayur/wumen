import type { SiteDefinition, SiteId } from '@/shared/types';
import { SITE_DEFINITIONS } from '@/shared/sites';

export interface PermissionsApiLike {
  contains(permissions: { origins: string[] }): Promise<boolean>;
  request(permissions: { origins: string[] }): Promise<boolean>;
  remove(permissions: { origins: string[] }): Promise<boolean>;
  getAll(): Promise<{ origins?: string[] }>;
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
