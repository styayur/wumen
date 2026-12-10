import { BaseAdapter, type AdapterEnvironment } from '@/core/adapter-manager';
import { requireSiteById } from '@/shared/sites';
import type { Rule } from '@/shared/types';

const site = requireSiteById('zhihu');

const SOURCE = 'Wumen DOM observation 2026-12; public behavior reference only';

export const ZHIHU_RULES: readonly Rule[] = Object.freeze([
  {
    id: 'zhihu-login-modal',
    platform: 'zhihu',
    feature: 'login-wall',
    description: '隐藏知乎登录弹窗与遮罩',
    selector: '.signFlowModal, .Modal-wrapper, .Modal-backdrop',
    action: 'removeOverlay',
    confidence: 'medium',
    priority: 100,
    enabledByDefault: true,
    exceptions: ['[class*="Viewer"]'],
    source: SOURCE,
    version: '0.1.0',
    unlockScroll: true,
    sideEffects: '极少数非登录弹窗也使用 Modal-wrapper 时可能被一并隐藏。',
  },
  {
    id: 'zhihu-login-banner',
    platform: 'zhihu',
    feature: 'login-wall',
    description: '隐藏登录引导横幅',
    selector: '.LoginGuide, [class*="LoginGuide"], .TopstoryContent .LoginBanner',
    action: 'hideBanner',
    confidence: 'medium',
    priority: 90,
    enabledByDefault: true,
    source: SOURCE,
    version: '0.1.0',
    sideEffects: '无',
  },
  {
    id: 'zhihu-app-download',
    platform: 'zhihu',
    feature: 'app-prompt',
    description: '隐藏 App 下载与打开 App 提示',
    selector:
      '.AppDownloadButton, .MobileAppHeader, .OpenInAppButton, [class*="AppDownload"], [class*="OpenInApp"]',
    action: 'hideBanner',
    confidence: 'high',
    priority: 80,
    enabledByDefault: true,
    source: SOURCE,
    version: '0.1.0',
    sideEffects: '无',
  },
  {
    id: 'zhihu-ads',
    platform: 'zhihu',
    feature: 'ads',
    description: '隐藏明确标注的广告模块',
    selector: '[data-ad], .Adblock, [class*="Adblock"]',
    action: 'hide',
    confidence: 'high',
    priority: 70,
    enabledByDefault: true,
    source: SOURCE,
    version: '0.1.0',
    sideEffects: '无',
  },
  {
    id: 'zhihu-sponsored',
    platform: 'zhihu',
    feature: 'ads',
    description: '过滤包含广告标识的推广卡片',
    selector: '[class*="Advert"], [class*="sponsored"], [class*="Commercial"]',
    action: 'filterSponsoredContent',
    confidence: 'medium',
    priority: 60,
    enabledByDefault: true,
    textPatterns: ['广告', '推广', '赞助', '品牌合作'],
    source: SOURCE,
    version: '0.1.0',
    sideEffects: '仅隐藏文本中明确包含推广标识的卡片。',
  },
  {
    id: 'zhihu-copy',
    platform: 'zhihu',
    feature: 'copy',
    description: '恢复正文的文本选择与复制',
    selector: '.RichText, .Post-RichText, .AnswerItem .RichText',
    action: 'restoreCopy',
    confidence: 'high',
    priority: 40,
    enabledByDefault: true,
    source: SOURCE,
    version: '0.1.0',
    sideEffects: '无',
  },
  {
    id: 'zhihu-recommend',
    platform: 'zhihu',
    feature: 'recommend',
    description: '过滤推荐流中的商业推广内容（默认关闭）',
    selector: '[class*="Recommend"] [class*="ad"], [class*="Recommend"] [class*="Commercial"]',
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

export class ZhihuAdapter extends BaseAdapter {
  constructor(env: AdapterEnvironment) {
    super(site, ZHIHU_RULES, env);
  }
}
