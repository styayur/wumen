import { GATE_PROFILES } from '@/adapters/gates';
import { BaseAdapter, type AdapterEnvironment } from '@/core/adapter-manager';
import { requireSiteById } from '@/shared/sites';
import type { Rule } from '@/shared/types';

const site = requireSiteById('rednote');

const SOURCE = 'wumen:observed:2026-12';
const NOTE_SAFE = ['.note-content', '.note-text', 'article'];

/*
 * RedNote keeps its own rule ids and selector set. Verification surfaces
 * (#redcaptcha, .access-modal) are never hidden: Wumen explains them instead
 * of bypassing them.
 */
export const REDNOTE_RULES: readonly Rule[] = Object.freeze([
  {
    id: 'rednote-login-modal',
    platform: 'rednote',
    feature: 'login-wall',
    description: '隐藏 RedNote 登录容器与登录模态（含 /zh 本地化页面）',
    selector: '.login-container, .login-modal, .xhs-login-modal',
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
    id: 'rednote-login-mask',
    platform: 'rednote',
    feature: 'login-wall',
    description: '仅当登录容器同时存在时隐藏遮罩',
    selector: '.reds-mask, .login-mask, .xhs-login-backdrop',
    action: 'removeOverlay',
    confidence: 'high',
    priority: 95,
    enabledByDefault: true,
    guard: {
      requireAny: ['.login-container', '.login-modal', '.xhs-login-modal'],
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
    id: 'rednote-app-promo',
    platform: 'rednote',
    feature: 'app-prompt',
    description: '隐藏打开 App 与下载 App 提示',
    selector: '.open-app-btn, .download-app, [class*="open-app"]',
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
    id: 'rednote-ads',
    platform: 'rednote',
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
    id: 'rednote-copy',
    platform: 'rednote',
    feature: 'copy',
    description: '恢复笔记正文的文本选择与复制',
    selector: '.note-content, .note-text, .note-detail .desc',
    action: 'restoreCopy',
    confidence: 'high',
    priority: 40,
    enabledByDefault: true,
    source: SOURCE,
    version: '0.4.0',
    sideEffects: '只处理笔记容器内的文本，不影响评论与搜索框。',
  },
  {
    id: 'rednote-recommend',
    platform: 'rednote',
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

export class RedNoteAdapter extends BaseAdapter {
  constructor(env: AdapterEnvironment) {
    super(site, REDNOTE_RULES, env, GATE_PROFILES.rednote);
  }
}
