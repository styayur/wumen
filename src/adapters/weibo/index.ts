import { BaseAdapter, type AdapterEnvironment } from '@/core/adapter-manager';
import { requireSiteById } from '@/shared/sites';
import type { Rule } from '@/shared/types';

const site = requireSiteById('weibo');

const SOURCE = 'Wumen DOM observation 2026-12; public behavior reference only';

export const WEIBO_RULES: readonly Rule[] = Object.freeze([
  {
    id: 'weibo-login-popup',
    platform: 'weibo',
    feature: 'login-wall',
    description: '隐藏微博登录弹窗与遮罩',
    selector: '#pl_login_form, .login-popup, .layer_login, [class*="loginLayer"]',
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
    id: 'weibo-app-download',
    platform: 'weibo',
    feature: 'app-prompt',
    description: '隐藏 App 下载与打开 App 提示',
    selector: '[class*="app-download"], .m-app-download, [class*="openApp"]',
    action: 'hideBanner',
    confidence: 'high',
    priority: 80,
    enabledByDefault: true,
    source: SOURCE,
    version: '0.1.0',
    sideEffects: '无',
  },
  {
    id: 'weibo-ads',
    platform: 'weibo',
    feature: 'ads',
    description: '隐藏信息流广告卡片',
    selector: '[action-type="feed_list_ad"], [adid], [mark="ads"], .wb-ad',
    action: 'filterSponsoredContent',
    confidence: 'high',
    priority: 70,
    enabledByDefault: true,
    textPatterns: ['广告', '推广', '赞助'],
    source: SOURCE,
    version: '0.1.0',
    sideEffects: '仅隐藏文本中明确包含推广标识的卡片。',
  },
  {
    id: 'weibo-copy',
    platform: 'weibo',
    feature: 'copy',
    description: '恢复微博正文的文本选择与复制',
    selector: '.detail_wbtext, .WB_text, .weibo-text',
    action: 'restoreCopy',
    confidence: 'high',
    priority: 40,
    enabledByDefault: true,
    source: SOURCE,
    version: '0.1.0',
    sideEffects: '无',
  },
  {
    id: 'weibo-recommend',
    platform: 'weibo',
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

export class WeiboAdapter extends BaseAdapter {
  constructor(env: AdapterEnvironment) {
    super(site, WEIBO_RULES, env);
  }
}
