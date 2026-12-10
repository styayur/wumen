import { describe, expect, it, vi } from 'vitest';
import {
  getGrantedSiteIds,
  hasSitePermission,
  removeSitePermission,
  requestSitePermission,
  siteIdsForOrigins,
  type PermissionsApiLike,
} from '@/core/permission-manager';
import { requireSiteById } from '@/shared/sites';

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
