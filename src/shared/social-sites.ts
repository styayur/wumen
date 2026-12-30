import type { SiteDefinition } from './types';

// Each profile binds one reviewed HTTPS origin to concrete public content.
// An empty main, a sign-in page or a feed skeleton is insufficient evidence.
export const SOCIAL_PROFILES = {
  threads: ['Threads', 'www.threads.com', 'a[href*="/post/"],article time,[role="feed"] time'],
  instagram: [
    'Instagram',
    'www.instagram.com',
    'main a[href*="/p/"],main a[href*="/reel/"],article time,article img',
  ],
  reddit: ['Reddit', 'www.reddit.com', 'shreddit-post[permalink],article a[href*="/comments/"]'],
  x: ['X', 'x.com', 'article[data-testid="tweet"] time,article a[href*="/status/"]'],
  facebook: ['Facebook', 'www.facebook.com', '[role="article"],article time'],
  pinterest: ['Pinterest', 'www.pinterest.com', 'a[href*="/pin/"] img'],
  quora: [
    'Quora',
    'www.quora.com',
    '[itemtype$="/Answer"],[data-testid="answer_content"],article [itemprop="text"]',
  ],
  tiktok: ['TikTok', 'www.tiktok.com', 'main video,a[href*="/video/"] img'],
  linkedin: [
    'LinkedIn',
    'www.linkedin.com',
    'main article,main .description__text,main [data-test-id="about-us"]',
  ],
  youtube: [
    'YouTube',
    'www.youtube.com',
    'ytd-watch-flexy video,ytd-rich-item-renderer a[href*="/watch"]',
  ],
  medium: ['Medium', 'medium.com', 'article p'],
} as const;

export type SocialSiteId = keyof typeof SOCIAL_PROFILES;
export const SOCIAL_SITES = Object.entries(SOCIAL_PROFILES).map<SiteDefinition>(
  ([key, [name, host, content]]) => ({
    id: key as SocialSiteId,
    name,
    domains: [host],
    matchPatterns: ['https://' + host + '/*'],
    adapterVersion: '0.8.0',
    status: 'experimental',
    capabilities:
      key === 'tiktok' || key === 'youtube'
        ? ['login-wall', 'app-prompt', 'continuity']
        : ['login-wall', 'app-prompt'],
    homepage: 'https://' + host + '/',
    contentSelectors: [content],
    loginSelectors: ['[role="dialog"] input[type="password"]', 'form[action*="/login"]'],
    semanticPrompts: true,
  }),
);
