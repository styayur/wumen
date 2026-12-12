import { BaseAdapter, type AdapterEnvironment } from '@/core/adapter-manager';
import { GATE_PROFILES } from '@/adapters/gates';
import { requireSiteById } from '@/shared/sites';
import type { Rule } from '@/shared/types';
import { createDouyinPlayerPreferences } from './player-preferences';

const site = requireSiteById('douyin');

const SOURCE = 'wumen:observed:2026-12';
const EASYLIST = 'easylistchina@2cbb483';
const PLAYER_SAFE = [
  '#sliderVideo',
  '[data-e2e="feed-active-video"]',
  '[data-e2e="video-desc"]',
  'video',
  '.video-player',
];

export const DOUYIN_RULES: readonly Rule[] = Object.freeze([
  {
    id: 'douyin-login-panel',
    platform: 'douyin',
    feature: 'login-wall',
    description: '隐藏抖音登录面板与遮罩',
    selector: '#login-panel, .login-mask, [class*="login-panel"]',
    action: 'removeOverlay',
    confidence: 'high',
    priority: 100,
    enabledByDefault: true,
    guard: { maxMatches: 6, protect: PLAYER_SAFE },
    source: SOURCE,
    version: '0.4.0',
    unlockScroll: true,
    sideEffects: '播放器与视频信息不会被隐藏；用户主动登录时暂时让行。',
  },
  {
    id: 'douyin-app-download',
    platform: 'douyin',
    feature: 'app-prompt',
    description: '隐藏下载 App 与打开 App 提示',
    selector: '[class*="download-app"], [class*="app-download"], [class*="open-app"]',
    action: 'hideBanner',
    confidence: 'medium',
    priority: 80,
    enabledByDefault: true,
    guard: { maxMatches: 10, protect: PLAYER_SAFE },
    source: SOURCE,
    version: '0.4.0',
    sideEffects: '无',
  },
  {
    id: 'douyin-ads',
    platform: 'douyin',
    feature: 'ads',
    description: '隐藏带明确广告标记的信息流与搜索结果',
    selector: '[data-e2e="feed-ad"], [data-e2e="search-ad"]',
    action: 'hide',
    confidence: 'high',
    priority: 70,
    enabledByDefault: true,
    guard: { maxMatches: 12, protect: PLAYER_SAFE },
    source: SOURCE,
    version: '0.4.0',
    sideEffects: '仅处理站点自身标注为广告的容器，不按正文关键词判断。',
  },
  {
    id: 'douyin-sidebar-ad-frame',
    platform: 'douyin',
    feature: 'ads',
    description: '隐藏视频侧栏的第三方广告 iframe',
    selector:
      '#videoSideBar iframe[title="广告"], #videoSideBar iframe[title="Advertisement"], #videoSideBar iframe[id^="ad-"], #videoSideBar iframe[data-e2e="ad"]',
    action: 'hide',
    confidence: 'medium',
    priority: 68,
    enabledByDefault: true,
    guard: { maxMatches: 4, protect: PLAYER_SAFE },
    source: EASYLIST,
    version: '0.4.0',
    sideEffects: '仅隐藏带广告标识的侧栏 iframe，不读取子页面。',
  },
  {
    id: 'douyin-video-app-overlay',
    platform: 'douyin',
    feature: 'video',
    description: '隐藏视频页面的 App 引导浮层，保留原生播放器',
    selector: '[class*="video-app-download"], [class*="app-guide"]',
    action: 'hideBanner',
    confidence: 'medium',
    priority: 60,
    enabledByDefault: true,
    guard: { maxMatches: 6, protect: PLAYER_SAFE },
    source: SOURCE,
    version: '0.4.0',
    sideEffects: '不会修改播放器控件、字幕或音量。',
  },
  {
    id: 'douyin-recommend',
    platform: 'douyin',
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

export class DouyinAdapter extends BaseAdapter {
  constructor(env: AdapterEnvironment) {
    super(site, DOUYIN_RULES, env, GATE_PROFILES.douyin, createDouyinPlayerPreferences);
  }
}
