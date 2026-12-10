import { BaseAdapter, type AdapterEnvironment } from '@/core/adapter-manager';
import { requireSiteById } from '@/shared/sites';
import type { Rule } from '@/shared/types';

const site = requireSiteById('bilibili');

const SOURCE = 'Wumen DOM observation 2026-12; public behavior reference only';

export const BILIBILI_RULES: readonly Rule[] = Object.freeze([
  {
    id: 'bilibili-login-modal',
    platform: 'bilibili',
    feature: 'login-wall',
    description: '隐藏 Bilibili 登录弹窗、登录提示浮层与遮罩',
    selector:
      '.bili-mini-mask, .bili-mini-login, .bili-mini-login-card, .login-panel, .login-panel-popover',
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
    id: 'bilibili-app-download',
    platform: 'bilibili',
    feature: 'app-prompt',
    description: '隐藏 App 下载入口与横幅',
    selector:
      '.m-navbar-app-download, .bili-app-download, [class*="app-download"], [class*="AppDownload"]',
    action: 'hideBanner',
    confidence: 'high',
    priority: 80,
    enabledByDefault: true,
    source: SOURCE,
    version: '0.1.0',
    sideEffects: '无',
  },
  {
    id: 'bilibili-ads',
    platform: 'bilibili',
    feature: 'ads',
    description: '隐藏广告标识视频卡片与广告横幅',
    selector:
      '.ad-report, [class*="ad-report"], .bili-video-card.is-ad, [class*="bili-video-card__info--ad"]',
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
    version: '0.1.0',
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
    source: SOURCE,
    version: '0.1.0',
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
    source: SOURCE,
    version: '0.1.0',
    sideEffects: '仅在用户手动开启“推荐内容过滤”后生效。',
  },
]);

export class BilibiliAdapter extends BaseAdapter {
  constructor(env: AdapterEnvironment) {
    super(site, BILIBILI_RULES, env);
  }
}
