import { BaseAdapter, type AdapterEnvironment } from '@/core/adapter-manager';
import { GATE_PROFILES } from '@/adapters/gates';
import { requireSiteById } from '@/shared/sites';
import type { Rule } from '@/shared/types';
import { createBilibiliFeedFilter } from './feed-filter';

const site = requireSiteById('bilibili');

const SOURCE = 'wumen:observed:2026-12';
const EASYLIST = 'easylistchina@2cbb483';
const BILIBILI_EVOLVED = 'bilibili-evolved@5015359';
// Header hover cards share the modal class on the public home page.
// They must never acquire scroll ownership or conceal a native entry.
const HEADER_SAFE = [
  'header *',
  'nav *',
  '[role="navigation"] *',
  '.bili-header *',
  '.header-avatar-unlogin-wrap',
  '.header-avatar-unlogin-wrap *',
];
const PLAYER_SAFE = [
  '#bilibili-player',
  '.bpx-player-container',
  'video',
  '.bpx-player-video-area',
  'bili-comments',
  '.comment',
  '.reply-item',
];

export const BILIBILI_RULES: readonly Rule[] = Object.freeze([
  {
    id: 'bilibili-login-modal',
    platform: 'bilibili',
    feature: 'login-wall',
    description: '隐藏 Bilibili 登录弹窗、提示浮层与遮罩',
    selector:
      '.bili-mini-mask, .bili-mini-login, .bili-mini-login-card, .login-panel, .login-panel-popover',
    action: 'removeOverlay',
    confidence: 'high',
    priority: 100,
    enabledByDefault: true,
    guard: { maxMatches: 6, protect: [...PLAYER_SAFE, ...HEADER_SAFE] },
    source: SOURCE,
    version: '0.8.0-dev.4',
    unlockScroll: true,
    sideEffects: '播放器、弹幕与评论区不会被隐藏；用户主动登录时暂时让行。',
  },
  {
    id: 'bilibili-app-download',
    platform: 'bilibili',
    feature: 'app-prompt',
    description: '隐藏 App 下载入口与横幅（含顶部“下载客户端”导航入口）',
    selector:
      '.m-navbar-app-download, .bili-app-download, [class*="app-download"], [class*="AppDownload"], a.left-entry__item-trigger[href*="app.bilibili.com"]',
    action: 'hideBanner',
    confidence: 'high',
    priority: 80,
    enabledByDefault: true,
    guard: { maxMatches: 10, protect: PLAYER_SAFE },
    source: SOURCE,
    version: '0.5.0',
    sideEffects: '仅移除下载入口本身，直播、搜索等相邻导航不受影响。',
  },
  {
    id: 'bilibili-nav-login-promo',
    platform: 'bilibili',
    feature: 'login-wall',
    description: '保留顶部登录入口，仅收起与导航分离的登录引导卡',
    selector: '.login-tip',
    action: 'hide',
    confidence: 'high',
    priority: 78,
    enabledByDefault: true,
    guard: {
      maxMatches: 6,
      requireAny: [
        '.header-avatar-unlogin-wrap:not([hidden],[aria-hidden="true"],[data-wumen-hidden])',
      ],
      protect: [...PLAYER_SAFE, ...HEADER_SAFE, 'input', 'iframe'],
      requireLoginSignal: true,
    },
    source: SOURCE,
    version: '0.8.0-dev.4',
    sideEffects: '缺少独立的顶部登录入口或用户主动登录时，保留引导卡。',
  },
  {
    id: 'bilibili-ads',
    platform: 'bilibili',
    feature: 'ads',
    description: '隐藏站点明确标注的广告卡片与广告标识',
    selector: '.ad-report, [class*="ad-report"], .bili-video-card.is-ad',
    action: 'hide',
    confidence: 'high',
    priority: 70,
    enabledByDefault: true,
    guard: { maxMatches: 12, protect: PLAYER_SAFE },
    source: SOURCE,
    version: '0.4.0',
    sideEffects: '仅处理带广告标识的容器，不按正文关键词判断。',
  },
  {
    id: 'bilibili-ad-cards',
    platform: 'bilibili',
    feature: 'ads',
    description: '隐藏动态、首页与视频页的广告卡片与推广楼层',
    selector:
      '.ad-e1, .ad-f, .adcard, .adcard-content, .palette-button-adcard, .bili-dyn-ads, .video-ad-creative-card, .video-page-game-card-small, .video-page-operator-card-small, .eva-banner, .eva-extension-area, .gg-floor-module, .recommended-container .business-card, [data-be-promotion-mark], .index-promote',
    action: 'hide',
    confidence: 'high',
    priority: 72,
    enabledByDefault: true,
    guard: { maxMatches: 20, protect: PLAYER_SAFE },
    source: `${EASYLIST} / ${BILIBILI_EVOLVED}`,
    version: '0.4.0',
    sideEffects: '播放器、弹幕与评论区始终受保护。',
  },
  {
    id: 'bilibili-feed-ad-links',
    platform: 'bilibili',
    feature: 'ads',
    description: '隐藏首页与推荐流中带 cm.bilibili.com 商业跳转的卡片',
    selector: '.feed-card, .bili-video-card',
    action: 'hide',
    confidence: 'high',
    priority: 74,
    enabledByDefault: true,
    guard: { maxMatches: 10, protect: PLAYER_SAFE, destination: 'bilibili-commercial' },
    source: `${EASYLIST} / ${BILIBILI_EVOLVED}`,
    version: '0.4.0',
    sideEffects: '只处理带明确商业跳转的卡片，普通推荐视频不受影响。',
  },
  {
    id: 'bilibili-tracked-ad-links',
    platform: 'bilibili',
    feature: 'ads',
    description: '隐藏带第三方广告跟踪地址的运营卡片',
    selector: '.operate-card[data-target-url]',
    action: 'hide',
    confidence: 'medium',
    priority: 66,
    enabledByDefault: true,
    guard: { maxMatches: 8, protect: PLAYER_SAFE, destination: 'ad-tracker' },
    source: EASYLIST,
    version: '0.4.0',
    sideEffects: '仅匹配明确的第三方广告跟踪域名。',
  },
  {
    id: 'bilibili-copy',
    platform: 'bilibili',
    feature: 'copy',
    description: '恢复专栏与视频简介的文本选择与复制',
    selector: '.article-content, .video-desc, .desc-info-text',
    action: 'restoreCopy',
    confidence: 'high',
    priority: 40,
    enabledByDefault: true,
    source: SOURCE,
    version: '0.4.0',
    sideEffects: '无',
  },
  {
    id: 'bilibili-video-app-overlay',
    platform: 'bilibili',
    feature: 'video',
    description: '隐藏播放器周边的 App 引导浮层，保留原生播放器与弹幕',
    selector: '[class*="video-app-download"], [class*="app-guide"]',
    action: 'hideBanner',
    confidence: 'medium',
    priority: 50,
    enabledByDefault: true,
    guard: { maxMatches: 6, protect: PLAYER_SAFE },
    source: SOURCE,
    version: '0.4.0',
    sideEffects: '不会修改播放器、字幕、弹幕、音量或全屏功能，也不绕过大会员与付费内容。',
  },
  {
    id: 'bilibili-recommend',
    platform: 'bilibili',
    feature: 'recommend',
    description: '过滤推荐流中的商业推广内容（默认关闭）',
    selector: '[class*="recommend"] [class*="ad"]',
    action: 'filterSponsoredContent',
    confidence: 'medium',
    priority: 30,
    enabledByDefault: false,
    textPatterns: ['广告', '推广', '赞助'],
    guard: { maxMatches: 10, protect: PLAYER_SAFE },
    source: SOURCE,
    version: '0.4.0',
    sideEffects: '仅在用户手动开启“非商业普通推荐内容过滤”后生效。',
  },
]);

export class BilibiliAdapter extends BaseAdapter {
  constructor(env: AdapterEnvironment) {
    super(site, BILIBILI_RULES, env, GATE_PROFILES.bilibili, createBilibiliFeedFilter);
  }
}
