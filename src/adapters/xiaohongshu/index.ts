import { BaseAdapter, type AdapterEnvironment } from '@/core/adapter-manager';
import { requireSiteById } from '@/shared/sites';
import type { Rule } from '@/shared/types';

const site = requireSiteById('xiaohongshu');

const SOURCE = 'Wumen DOM observation 2026-12; public behavior reference only';

export const XIAOHONGSHU_RULES: readonly Rule[] = Object.freeze([
  {
    id: 'xhs-login-modal',
    platform: 'xiaohongshu',
    feature: 'login-wall',
    description: '隐藏小红书登录弹窗',
    selector: '.login-container, .login-modal, [class*="login-container"], [class*="login-modal"]',
    action: 'removeOverlay',
    confidence: 'medium',
    priority: 100,
    enabledByDefault: true,
    source: SOURCE,
    version: '0.1.0',
    unlockScroll: true,
    sideEffects: '若页面使用同名类名承载其他弹窗，可能一并隐藏。',
  },
  {
    id: 'xhs-login-mask',
    platform: 'xiaohongshu',
    feature: 'login-wall',
    description: '隐藏登录遮罩层',
    selector: '.reds-mask, .login-mask',
    action: 'removeOverlay',
    confidence: 'medium',
    priority: 95,
    enabledByDefault: true,
    source: SOURCE,
    version: '0.1.0',
    unlockScroll: true,
    sideEffects: '无',
  },
  {
    id: 'xhs-app-download',
    platform: 'xiaohongshu',
    feature: 'app-prompt',
    description: '隐藏下载 App 提示',
    selector:
      '.download-app, .open-app, .download-btn, .app-download, [class*="download-app"], [class*="open-app"]',
    action: 'hideBanner',
    confidence: 'high',
    priority: 80,
    enabledByDefault: true,
    source: SOURCE,
    version: '0.1.0',
    sideEffects: '无',
  },
  {
    id: 'xhs-ads',
    platform: 'xiaohongshu',
    feature: 'ads',
    description: '隐藏明确标注的商业推广笔记',
    selector: '[class*="sponsored"], [class*="commercial"], [class*="note-ad"]',
    action: 'filterSponsoredContent',
    confidence: 'medium',
    priority: 70,
    enabledByDefault: true,
    textPatterns: ['广告', '赞助', '推广', '品牌合作'],
    source: SOURCE,
    version: '0.1.0',
    sideEffects: '仅隐藏文本中明确包含推广标识的内容。',
  },
  {
    id: 'xhs-copy',
    platform: 'xiaohongshu',
    feature: 'copy',
    description: '恢复笔记正文的文本选择与复制',
    selector: '.note-content, .note-text, .desc',
    action: 'restoreCopy',
    confidence: 'high',
    priority: 40,
    enabledByDefault: true,
    source: SOURCE,
    version: '0.1.0',
    sideEffects: '无',
  },
  {
    id: 'xhs-recommend',
    platform: 'xiaohongshu',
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

export class XiaohongshuAdapter extends BaseAdapter {
  constructor(env: AdapterEnvironment) {
    super(site, XIAOHONGSHU_RULES, env);
  }
}
