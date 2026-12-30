import { SOCIAL_SITES } from './social-sites';
import type { SiteDefinition, SiteId } from './types';

export const SITE_DEFINITIONS: readonly SiteDefinition[] = Object.freeze([
  {
    id: 'zhihu',
    name: '知乎',
    domains: ['zhihu.com'],
    // Reviewed scope: only the subdomains that actually serve user pages.
    // api/m service hosts stay outside the content-script surface.
    matchPatterns: ['*://www.zhihu.com/*', '*://zhuanlan.zhihu.com/*'],
    adapterVersion: '0.4.0',
    status: 'beta',
    capabilities: ['login-wall', 'ads', 'app-prompt', 'copy', 'continuity'],
    homepage: 'https://www.zhihu.com/',
    contentSelectors: ['.RichText', '.QuestionHeader-title', '.TopstoryItem', '.SearchResult-Card'],
    loginSelectors: ['.signFlowModal', '.Modal-backdrop', '.LoginGuide', '.LoginBanner'],
  },
  {
    id: 'xiaohongshu',
    name: '小红书',
    domains: ['xiaohongshu.com'],
    matchPatterns: ['*://www.xiaohongshu.com/*'],
    adapterVersion: '0.4.0',
    status: 'beta',
    capabilities: ['login-wall', 'ads', 'app-prompt', 'copy'],
    homepage: 'https://www.xiaohongshu.com/',
    contentSelectors: ['.note-content', '.note-item', '.feeds-page', '.explore-page'],
    loginSelectors: ['.login-container', '.login-modal', '.login-mask'],
  },
  {
    id: 'douyin',
    name: '抖音',
    domains: ['douyin.com'],
    matchPatterns: ['*://www.douyin.com/*'],
    adapterVersion: '0.4.0',
    status: 'experimental',
    capabilities: ['login-wall', 'ads', 'app-prompt', 'video', 'player', 'continuity'],
    homepage: 'https://www.douyin.com/',
    contentSelectors: [
      '[data-e2e="feed-active-video"]',
      '[data-e2e="video-desc"]',
      '#sliderVideo',
      'video:not(header *, .header-ui *, [data-e2e="live-player"] *, [data-e2e="feed-live"] *)',
    ],
    loginSelectors: ['#login-panel', '.login-mask', '[class*="login-panel"]'],
  },
  {
    id: 'bilibili',
    name: 'Bilibili',
    domains: ['bilibili.com'],
    // Every subdomain users actually browse: main site, space, live, dynamic
    // feed and search. Player/manga/member hosts are out of scope.
    matchPatterns: [
      '*://www.bilibili.com/*',
      '*://space.bilibili.com/*',
      '*://live.bilibili.com/*',
      '*://t.bilibili.com/*',
      '*://search.bilibili.com/*',
    ],
    adapterVersion: '0.4.0',
    status: 'beta',
    capabilities: ['login-wall', 'ads', 'app-prompt', 'copy', 'video', 'live', 'continuity'],
    homepage: 'https://www.bilibili.com/',
    contentSelectors: [
      '#bilibili-player',
      '.bpx-player-container',
      'h1.video-title',
      '.video-title',
      '.bili-video-card',
      '.article-content',
    ],
    loginSelectors: ['.bili-mini-mask', '.bili-mini-login', '.login-panel', '.login-panel-popover'],
  },
  {
    id: 'weibo',
    name: '微博',
    domains: ['weibo.com'],
    matchPatterns: ['*://weibo.com/*', '*://s.weibo.com/*'],
    adapterVersion: '0.4.0',
    status: 'experimental',
    capabilities: ['login-wall', 'ads', 'app-prompt', 'copy'],
    homepage: 'https://weibo.com/',
    contentSelectors: ['.Feed', '[class*="Feed"]', '.WB_text', '.detail_wbtext'],
    loginSelectors: ['#pl_login_form', '.login-popup', '.layer_login', '[class*="loginLayer"]'],
  },
  {
    id: 'rednote',
    name: 'RedNote',
    // Exactly the origin users browse. No wildcard subdomains, API, CDN,
    // login or cookie hosts.
    domains: ['rednote.com'],
    matchPatterns: ['https://rednote.com/*', 'https://www.rednote.com/*'],
    adapterVersion: '0.4.0',
    status: 'beta',
    capabilities: ['login-wall', 'ads', 'app-prompt', 'copy'],
    homepage: 'https://www.rednote.com/',
    contentSelectors: ['.note-content', '.note-item', '.feeds-page', '.explore-page'],
    loginSelectors: [
      '.xhs-login-modal',
      '.xhs-login-backdrop',
      '.login-modal',
      '.login-container',
      '.login-mask',
    ],
  },
  ...SOCIAL_SITES,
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
  // Site ownership alone does not imply permission to inject here.
  const site = getSiteByHostname(parsed.hostname);
  const hostPath = '://' + parsed.hostname + '/*';
  return site?.matchPatterns.some(
    (pattern) => pattern === '*' + hostPath || pattern === parsed.protocol.slice(0, -1) + hostPath,
  )
    ? site
    : null;
}
