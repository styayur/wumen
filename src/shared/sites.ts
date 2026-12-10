import type { SiteDefinition, SiteId } from './types';

export const SITE_DEFINITIONS: readonly SiteDefinition[] = Object.freeze([
  {
    id: 'zhihu',
    name: '知乎',
    domains: ['zhihu.com'],
    matchPatterns: ['*://*.zhihu.com/*'],
    adapterVersion: '0.1.0',
    status: 'beta',
    capabilities: ['login-wall', 'ads', 'app-prompt', 'copy'],
    homepage: 'https://www.zhihu.com/',
  },
  {
    id: 'xiaohongshu',
    name: '小红书',
    domains: ['xiaohongshu.com'],
    matchPatterns: ['*://*.xiaohongshu.com/*'],
    adapterVersion: '0.1.0',
    status: 'beta',
    capabilities: ['login-wall', 'ads', 'app-prompt', 'copy'],
    homepage: 'https://www.xiaohongshu.com/',
  },
  {
    id: 'douyin',
    name: '抖音',
    domains: ['douyin.com'],
    matchPatterns: ['*://*.douyin.com/*'],
    adapterVersion: '0.1.0',
    status: 'experimental',
    capabilities: ['login-wall', 'ads', 'app-prompt', 'video'],
    homepage: 'https://www.douyin.com/',
  },
  {
    id: 'bilibili',
    name: 'Bilibili',
    domains: ['bilibili.com'],
    matchPatterns: ['*://*.bilibili.com/*'],
    adapterVersion: '0.1.0',
    status: 'beta',
    capabilities: ['login-wall', 'ads', 'app-prompt', 'copy', 'video'],
    homepage: 'https://www.bilibili.com/',
  },
  {
    id: 'weibo',
    name: '微博',
    domains: ['weibo.com'],
    matchPatterns: ['*://*.weibo.com/*'],
    adapterVersion: '0.1.0',
    status: 'experimental',
    capabilities: ['login-wall', 'ads', 'app-prompt', 'copy'],
    homepage: 'https://weibo.com/',
  },
]);

export const SITE_MATCH_PATTERNS: readonly string[] = Object.freeze(
  SITE_DEFINITIONS.flatMap((site) => site.matchPatterns),
);

const SITE_BY_ID = new Map<SiteId, SiteDefinition>(SITE_DEFINITIONS.map((site) => [site.id, site]));

export function getSiteById(id: string): SiteDefinition | null {
  return SITE_BY_ID.get(id as SiteId) ?? null;
}

export function requireSiteById(id: SiteId): SiteDefinition {
  const site = getSiteById(id);
  if (!site) {
    throw new Error(`Missing site definition: ${id}`);
  }
  return site;
}

export function getSiteByHostname(hostname: string): SiteDefinition | null {
  const host = hostname.toLowerCase();
  for (const site of SITE_DEFINITIONS) {
    for (const domain of site.domains) {
      if (host === domain || host.endsWith(`.${domain}`)) {
        return site;
      }
    }
  }
  return null;
}

export function matchSiteUrl(url: URL | string): SiteDefinition | null {
  let parsed: URL;
  try {
    parsed = typeof url === 'string' ? new URL(url) : url;
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  return getSiteByHostname(parsed.hostname);
}
