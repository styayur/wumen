import { describe, expect, it, vi } from 'vitest';
import {
  disableSites,
  disableSitesForRemovedOrigins,
  getGrantedSiteIds,
  hasSitePermission,
  reconcileSettingsWithPermissions,
  removeSitePermission,
  requestSitePermission,
  siteIdsForOrigins,
  type PermissionLifecycleDeps,
  type PermissionsApiLike,
  type TabsApiLike,
} from '@/core/permission-manager';
import {
  createDefaultSiteSettings,
  loadSettings,
  saveSettings,
  setSiteEnabled,
} from '@/core/settings';
import { STORAGE_KEY } from '@/shared/constants';
import { requireSiteById } from '@/shared/sites';
import { createFakeStorage } from '../helpers';

function api(overrides: Partial<PermissionsApiLike> = {}): PermissionsApiLike {
  return {
    contains: vi.fn().mockResolvedValue(true),
    request: vi.fn().mockResolvedValue(true),
    remove: vi.fn().mockResolvedValue(true),
    getAll: vi.fn().mockResolvedValue({ origins: [] }),
    ...overrides,
  };
}

const zhihu = requireSiteById('zhihu');

describe('permission manager', () => {
  it('requests only the origins of the given site', async () => {
    const permissions = api();
    await expect(requestSitePermission(permissions, zhihu)).resolves.toBe(true);
    expect(permissions.request).toHaveBeenCalledWith({ origins: ['*://*.zhihu.com/*'] });
  });

  it('reports missing permission on API errors', async () => {
    const permissions = api({
      contains: vi.fn().mockRejectedValue(new Error('denied')),
      request: vi.fn().mockRejectedValue(new Error('denied')),
      remove: vi.fn().mockRejectedValue(new Error('denied')),
    });
    await expect(hasSitePermission(permissions, zhihu)).resolves.toBe(false);
    await expect(requestSitePermission(permissions, zhihu)).resolves.toBe(false);
    await expect(removeSitePermission(permissions, zhihu)).resolves.toBe(false);
  });

  it('removes only the origins of the given site', async () => {
    const permissions = api();
    await removeSitePermission(permissions, zhihu);
    expect(permissions.remove).toHaveBeenCalledWith({ origins: ['*://*.zhihu.com/*'] });
  });

  it('maps granted origins to site ids', async () => {
    const permissions = api({
      getAll: vi.fn().mockResolvedValue({ origins: ['*://*.zhihu.com/*', '*://*.bilibili.com/*'] }),
    });
    await expect(getGrantedSiteIds(permissions)).resolves.toEqual(['zhihu', 'bilibili']);
  });

  it('returns an empty list when getAll fails', async () => {
    const permissions = api({ getAll: vi.fn().mockRejectedValue(new Error('boom')) });
    await expect(getGrantedSiteIds(permissions)).resolves.toEqual([]);
  });

  it('ignores unknown and partial origins', () => {
    expect(
      siteIdsForOrigins(['*://*.example.com/*', '*://zhihu.com/*', 'https://www.zhihu.com/*']),
    ).toEqual([]);
  });
});

function tabsApi(tabIds: number[]): TabsApiLike & {
  sendMessage: ReturnType<typeof vi.fn>;
} {
  return {
    query: vi.fn().mockResolvedValue(tabIds.map((id) => ({ id }))),
    sendMessage: vi.fn().mockResolvedValue({ ok: true }),
  };
}

function lifecycle(
  permissions: PermissionsApiLike,
  storage: ReturnType<typeof createFakeStorage>,
  tabs: TabsApiLike,
): PermissionLifecycleDeps {
  return { permissions, storage, tabs };
}

describe('permission lifecycle', () => {
  it('disables the site, persists opt-out, and notifies every open tab', async () => {
    const storage = createFakeStorage();
    const features = createDefaultSiteSettings().features;
    await saveSettings(storage, {
      schemaVersion: 2,
      sites: { zhihu: { enabled: true, features } },
    });
    const tabs = tabsApi([11, 12, 13]);
    const deps = lifecycle(
      api({ getAll: vi.fn().mockResolvedValue({ origins: [] }) }),
      storage,
      tabs,
    );

    await expect(disableSites(['zhihu'], deps)).resolves.toEqual(['zhihu']);

    expect((await loadSettings(storage)).sites.zhihu?.enabled).toBe(false);
    expect(tabs.sendMessage).toHaveBeenCalledTimes(3);
    for (const tabId of [11, 12, 13]) {
      expect(tabs.sendMessage).toHaveBeenCalledWith(tabId, {
        type: 'wumen:site-disabled',
        siteId: 'zhihu',
      });
    }
  });

  it('creates an explicit disabled entry so re-granting cannot auto-enable', async () => {
    const storage = createFakeStorage();
    const tabs = tabsApi([1]);
    const deps = lifecycle(api(), storage, tabs);

    await disableSites(['zhihu'], deps);

    expect((await loadSettings(storage)).sites.zhihu?.enabled).toBe(false);
  });

  it('handles an external permission removal without touching other sites', async () => {
    const storage = createFakeStorage();
    const features = createDefaultSiteSettings().features;
    await saveSettings(storage, {
      schemaVersion: 2,
      sites: {
        zhihu: { enabled: true, features },
        bilibili: { enabled: true, features },
      },
    });
    const permissions = api({
      contains: vi.fn(async ({ origins }) => !origins.includes('*://*.zhihu.com/*')),
    });
    const tabs = tabsApi([1, 2, 3]);
    const deps = lifecycle(permissions, storage, tabs);

    await expect(disableSitesForRemovedOrigins(['*://*.zhihu.com/*'], deps)).resolves.toEqual([
      'zhihu',
    ]);

    const settings = await loadSettings(storage);
    expect(settings.sites.zhihu?.enabled).toBe(false);
    expect(settings.sites.bilibili?.enabled).toBe(true);
    expect(tabs.sendMessage).toHaveBeenCalledTimes(3);
    expect(tabs.sendMessage).toHaveBeenCalledWith(1, {
      type: 'wumen:site-disabled',
      siteId: 'zhihu',
    });
  });

  it('keeps a site active when only part of its permission was reported removed', async () => {
    const storage = createFakeStorage();
    await setSiteEnabled(storage, 'zhihu', true);
    const tabs = tabsApi([1]);
    const deps = lifecycle(api({ contains: vi.fn().mockResolvedValue(true) }), storage, tabs);

    await expect(disableSitesForRemovedOrigins(['*://*.zhihu.com/*'], deps)).resolves.toEqual([]);

    expect((await loadSettings(storage)).sites.zhihu?.enabled).toBe(true);
    expect(tabs.sendMessage).not.toHaveBeenCalled();
  });

  it('does not revoke when the permissions API fails during removal', async () => {
    const storage = createFakeStorage();
    await setSiteEnabled(storage, 'zhihu', true);
    const deps = lifecycle(
      api({ contains: vi.fn().mockRejectedValue(new Error('worker restarting')) }),
      storage,
      tabsApi([1]),
    );

    await expect(disableSitesForRemovedOrigins(['*://*.zhihu.com/*'], deps)).resolves.toEqual([]);
    expect((await loadSettings(storage)).sites.zhihu?.enabled).toBe(true);
  });

  it('reconciles stale enabled settings after a restart', async () => {
    const storage = createFakeStorage();
    const features = createDefaultSiteSettings().features;
    await saveSettings(storage, {
      schemaVersion: 2,
      sites: {
        zhihu: { enabled: true, features },
        xiaohongshu: { enabled: true, features },
        bilibili: { enabled: false, features },
      },
    });
    const permissions = api({
      contains: vi.fn(async ({ origins }) => !origins.includes('*://*.zhihu.com/*')),
    });
    const tabs = tabsApi([4, 5]);
    const deps = lifecycle(permissions, storage, tabs);

    await expect(reconcileSettingsWithPermissions(deps)).resolves.toEqual(['zhihu']);

    const settings = await loadSettings(storage);
    expect(settings.sites.zhihu?.enabled).toBe(false);
    expect(settings.sites.xiaohongshu?.enabled).toBe(true);
    expect(settings.sites.bilibili?.enabled).toBe(false);
    expect(settings.sites.douyin).toBeUndefined();
    expect(tabs.sendMessage).toHaveBeenCalledWith(4, {
      type: 'wumen:site-disabled',
      siteId: 'zhihu',
    });
  });

  it('leaves settings untouched when the permission snapshot is unavailable', async () => {
    const storage = createFakeStorage();
    await setSiteEnabled(storage, 'zhihu', true);
    const tabs = tabsApi([1]);
    const deps = lifecycle(
      api({ contains: vi.fn().mockRejectedValue(new Error('no access')) }),
      storage,
      tabs,
    );

    await expect(reconcileSettingsWithPermissions(deps)).resolves.toEqual([]);
    expect((await loadSettings(storage)).sites.zhihu?.enabled).toBe(true);
    expect(tabs.sendMessage).not.toHaveBeenCalled();
  });

  it('does not create settings for sites that were never enabled', async () => {
    const storage = createFakeStorage();
    const deps = lifecycle(
      api({ getAll: vi.fn().mockResolvedValue({ origins: [] }) }),
      storage,
      tabsApi([1]),
    );

    await reconcileSettingsWithPermissions(deps);

    expect(storage.data.get(STORAGE_KEY)).toBeUndefined();
  });
});
