import { describe, expect, it } from 'vitest';
import {
  clearSettings,
  createDefaultSiteSettings,
  getSiteSettings,
  loadSettings,
  normalizeFeatures,
  normalizeSettings,
  normalizeSiteSettings,
  saveSettings,
  setFeatureEnabled,
  setSiteEnabled,
} from '@/core/settings';
import { DEFAULT_FEATURE_FLAGS, SETTINGS_SCHEMA_VERSION, STORAGE_KEY } from '@/shared/constants';
import type { WumenSettings } from '@/shared/types';
import { createFakeStorage } from '../helpers';

describe('settings defaults and normalization', () => {
  it('enables every feature except recommendations', () => {
    expect(createDefaultSiteSettings()).toEqual({
      enabled: true,
      features: { ...DEFAULT_FEATURE_FLAGS, recommend: false },
    });
  });

  it('fills missing features and ignores non-boolean values', () => {
    const features = normalizeFeatures({ ads: false, copy: 'yes', unknown: true, recommend: true });
    expect(features.ads).toBe(false);
    expect(features.copy).toBe(true);
    expect(features.recommend).toBe(true);
    expect('unknown' in features).toBe(false);
  });

  it('falls back to defaults for malformed site settings', () => {
    expect(normalizeSiteSettings(null)).toEqual(createDefaultSiteSettings());
    expect(normalizeSiteSettings({ enabled: 'no', features: null })).toEqual(
      createDefaultSiteSettings(),
    );
  });

  it('keeps known sites and drops unknown ones', () => {
    const settings = normalizeSettings({
      sites: {
        zhihu: { enabled: false, features: { ads: false } },
        example: { enabled: true, features: {} },
      },
      schemaVersion: 99,
    });
    expect(settings.schemaVersion).toBe(SETTINGS_SCHEMA_VERSION);
    expect(Object.keys(settings.sites)).toEqual(['zhihu']);
    expect(settings.sites.zhihu?.enabled).toBe(false);
    expect(settings.sites.zhihu?.features.ads).toBe(false);
    expect(settings.sites.zhihu?.features.copy).toBe(true);
  });

  it('returns defaults for missing site entries', () => {
    const settings: WumenSettings = { schemaVersion: 2, sites: {} };
    expect(getSiteSettings(settings, 'zhihu')).toEqual(createDefaultSiteSettings());
  });
});

describe('settings persistence', () => {
  it('round-trips through storage', async () => {
    const area = createFakeStorage();
    const settings: WumenSettings = {
      schemaVersion: 2,
      sites: { zhihu: { enabled: false, features: { ...DEFAULT_FEATURE_FLAGS } } },
    };
    await saveSettings(area, settings);
    expect(area.data.get(STORAGE_KEY)).toEqual(settings);
    await expect(loadSettings(area)).resolves.toEqual(settings);
  });

  it('returns defaults when storage is empty', async () => {
    const area = createFakeStorage();
    await expect(loadSettings(area)).resolves.toEqual({
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      sites: {},
    });
  });

  it('toggles site enablement without losing features', async () => {
    const area = createFakeStorage();
    await setFeatureEnabled(area, 'zhihu', 'ads', false);
    const settings = await setSiteEnabled(area, 'zhihu', false);
    expect(settings.sites.zhihu?.enabled).toBe(false);
    expect(settings.sites.zhihu?.features.ads).toBe(false);
  });

  it('toggles a single feature', async () => {
    const area = createFakeStorage();
    const settings = await setFeatureEnabled(area, 'bilibili', 'recommend', true);
    expect(settings.sites.bilibili?.features.recommend).toBe(true);
    expect(settings.sites.bilibili?.features.ads).toBe(true);
  });

  it('clears stored settings', async () => {
    const area = createFakeStorage();
    await setSiteEnabled(area, 'weibo', true);
    await clearSettings(area);
    expect(area.data.size).toBe(0);
  });
});

describe('settings migration', () => {
  it('copies v1 settings forward, preserving opt-out and custom features', async () => {
    const area = createFakeStorage();
    area.data.set('wumen.settings.v1', {
      schemaVersion: 1,
      sites: {
        zhihu: { enabled: false, features: { ads: false } },
        bilibili: { enabled: true },
      },
    });

    const settings = await loadSettings(area);

    expect(settings.schemaVersion).toBe(2);
    expect(settings.sites.zhihu?.enabled).toBe(false);
    expect(settings.sites.zhihu?.features.ads).toBe(false);
    expect(settings.sites.zhihu?.features.copy).toBe(true);
    expect(settings.sites.bilibili?.enabled).toBe(true);
    expect(area.data.get(STORAGE_KEY)).toEqual(settings);
    expect(area.data.has('wumen.settings.v1')).toBe(true);
  });

  it('prefers the v2 key when both exist', async () => {
    const area = createFakeStorage();
    area.data.set('wumen.settings.v1', { schemaVersion: 1, sites: { zhihu: { enabled: false } } });
    area.data.set(STORAGE_KEY, {
      schemaVersion: 2,
      sites: { zhihu: { ...createDefaultSiteSettings(), enabled: true } },
    });

    const settings = await loadSettings(area);

    expect(settings.sites.zhihu?.enabled).toBe(true);
  });

  it('removes the legacy key too', async () => {
    const area = createFakeStorage();
    area.data.set('wumen.settings.v1', { schemaVersion: 1, sites: {} });
    await clearSettings(area);
    expect(area.data.size).toBe(0);
  });
});
