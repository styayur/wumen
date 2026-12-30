import type { Rule } from '@/shared/types';

// The shipped rule catalogue retains its original Chinese audit descriptions.
// English descriptions stay in the popup bundle and cannot affect rule matching.
type RuleText = readonly [title: string, impact?: string];
const app: RuleText = ['Hide prompts to open or download the app'];
const recommendation: RuleText = [
  'Filter promotions in recommendations',
  'Requires the optional recommendation filter.',
];
const mask: RuleText = [
  'Hide a backdrop only with a sign-in dialog',
  'Image viewers and comment dialogs stay visible.',
];
const noteLogin: RuleText = [
  'Hide sign-in dialogs on note pages',
  'Containers without sign-in evidence stay visible.',
];
const noteAds: RuleText = [
  'Hide explicitly sponsored notes',
  'Text in the note itself never triggers filtering.',
];
const markedAds: RuleText = [
  'Hide ads marked by the site',
  'The rule checks ad markers, not the text of a post.',
];

const english: Record<string, RuleText> = {
  'xhs-login-modal': noteLogin,
  'xhs-login-mask': mask,
  'xhs-app-download': app,
  'xhs-ads': noteAds,
  'xhs-copy': [
    'Restore text selection and copying in notes',
    'Only note descriptions are affected.',
  ],
  'xhs-recommend': recommendation,
  'rednote-login-modal': noteLogin,
  'rednote-login-mask': mask,
  'rednote-app-promo': app,
  'rednote-ads': noteAds,
  'rednote-copy': [
    'Restore text selection and copying in notes',
    'Comments and search fields are unchanged.',
  ],
  'rednote-recommend': recommendation,
  'zhihu-login-modal': [
    'Hide sign-in prompts',
    'The sign-in button remains available. Wumen steps aside when you sign in.',
  ],
  'zhihu-login-mask': mask,
  'zhihu-generic-modal': [
    'Hide generic dialogs with clear sign-in evidence',
    'Other dialogs stay visible.',
  ],
  'zhihu-login-banner': ['Hide the sign-in banner'],
  'zhihu-app-download': app,
  'zhihu-ads': markedAds,
  'zhihu-ad-cards': [
    'Hide ad cards and ads in trending topics',
    'Answers and articles stay visible.',
  ],
  'zhihu-ad-link-cards': [
    'Hide desktop ads, related ads and product cards',
    'Large batches are split up. Article text stays visible.',
  ],
  'zhihu-sponsored': [
    'Filter cards with a promotion label and matching markup',
    'Containers with content or players stay visible.',
  ],
  'zhihu-copy': ['Restore article selection and copying'],
  'zhihu-recommend': recommendation,
  'douyin-login-panel': [
    'Hide sign-in prompts and their backdrops',
    'The player, video details and sign-in dialogs you open stay visible.',
  ],
  'douyin-app-download': app,
  'douyin-ads': markedAds,
  'douyin-sidebar-ad-frame': [
    'Hide marked ad frames beside the video',
    'Wumen does not read the embedded page.',
  ],
  'douyin-video-app-overlay': [
    'Hide app prompts over video',
    'Player controls, captions and volume are unchanged.',
  ],
  'douyin-recommend': recommendation,
  'weibo-login-popup': [
    'Hide sign-in prompts and their backdrops',
    'Wumen steps aside when you sign in.',
  ],
  'weibo-app-download': app,
  'weibo-ads': markedAds,
  'weibo-ad-slots': ['Hide marked ad slots in feeds and sidebars', 'Posts stay visible.'],
  'weibo-copy': ['Restore text selection and copying in posts'],
  'weibo-recommend': recommendation,
  'bilibili-login-modal': [
    'Hide sign-in prompts and their backdrops',
    'The player, danmaku, comments and dialogs you open stay visible.',
  ],
  'bilibili-app-download': [
    'Hide app banners and download links',
    'Adjacent navigation links stay available.',
  ],
  'bilibili-nav-login-promo': [
    'Hide the separate sign-in card',
    'Keep it when no header sign-in button exists or you initiate sign-in.',
  ],
  'bilibili-ads': markedAds,
  'bilibili-ad-cards': [
    'Hide ads on home, feed and video pages',
    'Player, danmaku and comments stay visible.',
  ],
  'bilibili-feed-ad-links': [
    'Hide cards linking to cm.bilibili.com',
    'Ordinary video recommendations stay visible.',
  ],
  'bilibili-tracked-ad-links': [
    'Hide promotions with ad tracking links',
    'Only known third-party ad tracking domains match.',
  ],
  'bilibili-copy': ['Restore text selection and copying in articles and video descriptions'],
  'bilibili-video-app-overlay': [
    'Hide app prompts around the player',
    'Player controls and paid access requirements are unchanged.',
  ],
  'bilibili-recommend': recommendation,
};

export function englishRuleText(rule: Rule): RuleText {
  return english[rule.id] ?? [rule.id];
}
