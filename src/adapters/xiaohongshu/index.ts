import { GATE_PROFILES } from '@/adapters/gates';
import { BaseAdapter, type AdapterEnvironment } from '@/core/adapter-manager';
import { requireSiteById } from '@/shared/sites';
import type { Rule } from '@/shared/types';

const site = requireSiteById('xiaohongshu');

const SOURCE = 'wumen:observed:2026-12';
const NOTE_SAFE = ['.note-content', '.note-text', 'article'];

export const XIAOHONGSHU_RULES: readonly Rule[] = Object.freeze([
  {
    id: 'xhs-login-modal',
    platform: 'xiaohongshu',
    feature: 'login-wall',
    description: '隐藏小红书登录容器与登录模态',
    selector: '.login-container, .login-modal',
    action: 'removeOverlay',
    confidence: 'high',
    priority: 100,
    enabledByDefault: true,
    guard: { maxMatches: 4, protect: NOTE_SAFE },
    source: SOURCE,
    version: '0.4.0',
    unlockScroll: true,
    sideEffects: '无登录语义的同名容器不会被误伤。',
  },
  {
    id: 'xhs-login-mask',
    platform: 'xiaohongshu',
    feature: 'login-wall',
    description: '仅当登录容器同时存在时隐藏遮罩',
    selector: '.reds-mask, .login-mask',
    action: 'removeOverlay',
    confidence: 'high',
    priority: 95,
    enabledByDefault: true,
    guard: {
      requireAny: ['.login-container', '.login-modal'],
      requireLoginSignal: true,
      maxMatches: 3,
      protect: NOTE_SAFE,
    },
    source: SOURCE,
    version: '0.4.0',
    unlockScroll: true,
    sideEffects: '图片查看器、评论弹层使用的遮罩不会被隐藏。',
  },
  {
    id: 'xhs-app-download',
    platform: 'xiaohongshu',
    feature: 'app-prompt',
    description: '隐藏下载 App 与打开 App 提示',
    selector:
      '.download-app, .open-app, .download-btn, .app-download, [class*="download-app"], [class*="open-app"]',
    action: 'hideBanner',
    confidence: 'high',
    priority: 80,
    enabledByDefault: true,
    guard: { maxMatches: 10, protect: NOTE_SAFE },
    source: SOURCE,
    version: '0.4.0',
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
    guard: { maxMatches: 20, protect: NOTE_SAFE },
    source: SOURCE,
    version: '0.4.0',
    sideEffects: '笔记正文即使包含这些词也不会被隐藏。',
  },
  {
    id: 'xhs-copy',
    platform: 'xiaohongshu',
    feature: 'copy',
    description: '恢复笔记正文的文本选择与复制',
    selector: '.note-content, .note-text, .note-detail .desc, .note-scroller .desc',
    action: 'restoreCopy',
    confidence: 'high',
    priority: 40,
    enabledByDefault: true,
    source: SOURCE,
    version: '0.4.0',
    sideEffects: '不再对任意 .desc 生效，只处理笔记容器内的描述区域。',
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
    guard: { maxMatches: 10, protect: NOTE_SAFE },
    source: SOURCE,
    version: '0.4.0',
    sideEffects: '仅在用户手动开启“非商业普通推荐内容过滤”后生效。',
  },
]);

export class XiaohongshuAdapter extends BaseAdapter {
  constructor(env: AdapterEnvironment) {
    super(site, XIAOHONGSHU_RULES, env, GATE_PROFILES.xiaohongshu);
  }
}
