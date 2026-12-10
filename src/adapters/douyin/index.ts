import { BaseAdapter, type AdapterEnvironment } from '@/core/adapter-manager';
import { requireSiteById } from '@/shared/sites';
import type { Rule } from '@/shared/types';

const site = requireSiteById('douyin');

const SOURCE = 'Wumen DOM observation 2026-12; public behavior reference only';

export const DOUYIN_RULES: readonly Rule[] = Object.freeze([
  {
    id: 'douyin-login-panel',
    platform: 'douyin',
    feature: 'login-wall',
    description: '隐藏抖音登录面板与遮罩',
    selector: '#login-panel, .login-mask, [class*="login-panel"], [class*="LoginPanel"]',
    action: 'removeOverlay',
    confidence: 'medium',
    priority: 100,
    enabledByDefault: true,
    source: SOURCE,
    version: '0.1.0',
    unlockScroll: true,
    sideEffects: '无',
  },
  {
    id: 'douyin-app-download',
    platform: 'douyin',
    feature: 'app-prompt',
    description: '隐藏下载 App 提示',
    selector: '[class*="download-app"], [class*="app-download"], [class*="open-app"]',
    action: 'hideBanner',
    confidence: 'high',
    priority: 80,
    enabledByDefault: true,
    source: SOURCE,
    version: '0.1.0',
    sideEffects: '无',
  },
  {
    id: 'douyin-ads',
    platform: 'douyin',
    feature: 'ads',
    description: '隐藏信息流与搜索中的广告卡片',
    selector:
      '[data-e2e="feed-ad"], [data-e2e="search-ad"], [class*="ad-card"], [class*="ad-banner"]',
    action: 'filterSponsoredContent',
    confidence: 'medium',
    priority: 70,
    enabledByDefault: true,
    textPatterns: ['广告', '推广', '赞助'],
    source: SOURCE,
    version: '0.1.0',
    sideEffects: '仅隐藏文本中明确包含推广标识的卡片。',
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
    source: SOURCE,
    version: '0.1.0',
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
    source: SOURCE,
    version: '0.1.0',
    sideEffects: '仅在用户手动开启“推荐内容过滤”后生效。',
  },
]);

export class DouyinAdapter extends BaseAdapter {
  constructor(env: AdapterEnvironment) {
    super(site, DOUYIN_RULES, env);
  }
}
