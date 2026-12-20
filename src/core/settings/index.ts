import {
  DEFAULT_FEATURE_FLAGS,
  FEATURE_ORDER,
  LEGACY_STORAGE_KEYS,
  SETTINGS_SCHEMA_VERSION,
  STORAGE_KEY,
} from '@/shared/constants';
import type { FeatureFlags, FeatureId, SiteId, SiteSettings, WumenSettings } from '@/shared/types';
import { getSiteById } from '@/shared/sites';

export interface StorageAreaLike {
  get(keys: string | string[] | Record<string, unknown> | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export function createDefaultSiteSettings(): SiteSettings {
  return {
    enabled: true,
    features: { ...DEFAULT_FEATURE_FLAGS },
  };
}

export function normalizeFeatures(raw: unknown): FeatureFlags {
  const features: FeatureFlags = { ...DEFAULT_FEATURE_FLAGS };
  if (!raw || typeof raw !== 'object') {
    return features;
  }
  const record = raw as Record<string, unknown>;
  for (const feature of FEATURE_ORDER) {
    const value = record[feature];
    if (typeof value === 'boolean') {
      features[feature] = value;
    }
  }
  return features;
}

export function normalizeSiteSettings(raw: unknown): SiteSettings {
  if (!raw || typeof raw !== 'object') {
    return createDefaultSiteSettings();
  }
  const record = raw as Record<string, unknown>;
  return {
    enabled: typeof record.enabled === 'boolean' ? record.enabled : true,
    features: normalizeFeatures(record.features),
  };
}

/**
 * Reads schema 1 (v0.1/v0.2) and schema 2 data into the current shape. Explicit
 * `enabled: false` records survive migration, so paused or permission-revoked
 * sites never silently re-enable. Unknown sites are dropped.
 */
export function normalizeSettings(raw: unknown): WumenSettings {
  const settings: WumenSettings = { schemaVersion: SETTINGS_SCHEMA_VERSION, sites: {} };
  if (!raw || typeof raw !== 'object') {
    return settings;
  }
  if ((raw as Record<string, unknown>).globallyEnabled === false) settings.globallyEnabled = false;
  const sites = (raw as Record<string, unknown>).sites;
  if (!sites || typeof sites !== 'object') {
    return settings;
  }
  for (const [siteId, value] of Object.entries(sites as Record<string, unknown>)) {
    if (!getSiteById(siteId)) {
      continue;
    }
    settings.sites[siteId as SiteId] = normalizeSiteSettings(value);
  }
  return settings;
}

export function getSiteSettings(settings: WumenSettings, siteId: SiteId): SiteSettings {
  return settings.sites[siteId] ?? createDefaultSiteSettings();
}

function hasLegacySettings(raw: Record<string, unknown>): string | null {
  for (const key of LEGACY_STORAGE_KEYS) {
    if (raw[key] !== undefined) {
      return key;
    }
  }
  return null;
}

/**
 * Loads current settings, falling back to the v0.1/v0.2 key. A legacy record is
 * normalized and copied to the current key so later reads see one source of
 * truth; the legacy key itself is left untouched to keep rollback safe.
 */
export async function loadSettings(area: StorageAreaLike): Promise<WumenSettings> {
  const raw = await area.get([STORAGE_KEY, ...LEGACY_STORAGE_KEYS]);
  const current = raw[STORAGE_KEY];
  if (current !== undefined) {
    return normalizeSettings(current);
  }

  const legacyKey = hasLegacySettings(raw);
  if (legacyKey === null) {
    return normalizeSettings(undefined);
  }

  const migrated = normalizeSettings(raw[legacyKey]);
  await area.set({ [STORAGE_KEY]: migrated });
  return migrated;
}

export async function saveSettings(area: StorageAreaLike, settings: WumenSettings): Promise<void> {
  await area.set({ [STORAGE_KEY]: { ...settings, schemaVersion: SETTINGS_SCHEMA_VERSION } });
}

export async function setGloballyEnabled(area: StorageAreaLike, enabled: boolean) {
  const settings = await loadSettings(area);
  if (enabled) delete settings.globallyEnabled;
  else settings.globallyEnabled = false;
  await saveSettings(area, settings);
}

export async function setSiteEnabled(
  area: StorageAreaLike,
  siteId: SiteId,
  enabled: boolean,
): Promise<WumenSettings> {
  const settings = await loadSettings(area);
  const current = getSiteSettings(settings, siteId);
  settings.sites[siteId] = { ...current, enabled };
  await saveSettings(area, settings);
  return settings;
}

export async function setFeatureEnabled(
  area: StorageAreaLike,
  siteId: SiteId,
  feature: FeatureId,
  enabled: boolean,
): Promise<WumenSettings> {
  const settings = await loadSettings(area);
  const current = getSiteSettings(settings, siteId);
  settings.sites[siteId] = {
    ...current,
    features: { ...current.features, [feature]: enabled },
  };
  await saveSettings(area, settings);
  return settings;
}

export async function clearSettings(area: StorageAreaLike): Promise<void> {
  await area.remove([STORAGE_KEY, ...LEGACY_STORAGE_KEYS]);
}
