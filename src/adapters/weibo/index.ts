import { BaseAdapter, type AdapterEnvironment } from '@/core/adapter-manager';
import { GATE_PROFILES } from '@/adapters/gates';
import { requireSiteById } from '@/shared/sites';
import type { Rule } from '@/shared/types';

const site = requireSiteById('weibo');

const SOURCE = 'wumen:observed:2026-12';
const EASYLIST = 'easylistchina@2cbb483';
const FEED_SAFE = ['.WB_text', '.detail_wbtext', '.weibo-text', '.Feed'];

export const WEIBO_RULES: readonly Rule[] = Object.freeze([
  {
    id: 'weibo-login-popup',
    platform: 'weibo',
    feature: 'login-wall',
    description: '隐藏微博登录弹窗与遮罩',
    selector: '#pl_login_form, .login-popup, .layer_login, [class*="loginLayer"]',
    action: 'removeOverlay',
    confidence: 'high',
    priority: 100,
    enabledByDefault: true,
    guard: { maxMatches: 5, protect: FEED_SAFE },
    source: SOURCE,
    version: '0.4.0',
    unlockScroll: true,
    sideEffects: '用户主动打开的登录窗口会在点击后暂时让行。',
  },
  {
    id: 'weibo-app-download',
    platform: 'weibo',
    feature: 'app-prompt',
    description: '隐藏 App 下载与打开 App 提示',
    selector: '[class*="app-download"], .m-app-download, [class*="openApp"]',
    action: 'hideBanner',
    confidence: 'medium',
    priority: 80,
    enabledByDefault: true,
    guard: { maxMatches: 10, protect: FEED_SAFE },
    source: SOURCE,
    version: '0.4.0',
    sideEffects: '无',
  },
  {
    id: 'weibo-ads',
    platform: 'weibo',
    feature: 'ads',
    description: '隐藏带明确广告标记的信息流卡片',
    selector: '[action-type="feed_list_ad"], [adid], [mark="ads"], .wb-ad',
    action: 'hide',
    confidence: 'high',
    priority: 70,
    enabledByDefault: true,
    guard: { maxMatches: 30, protect: FEED_SAFE },
    source: SOURCE,
    version: '0.4.0',
    sideEffects: '仅处理站点自身标注为广告的容器，不按正文关键词判断。',
  },
  {
    id: 'weibo-ad-slots',
    platform: 'weibo',
    feature: 'ads',
    description: '隐藏带广告属性或广告类名的信息流与侧栏模块',
    selector:
      'div[feedtype="ad"], div[ad-data], .con_ad, .UG_bn_a, .pic_ad, a[action-type="realtimehot_ad"], .wbpro-ad-tag',
    action: 'hide',
    confidence: 'high',
    priority: 72,
    enabledByDefault: true,
    guard: { maxMatches: 20, protect: FEED_SAFE },
    source: EASYLIST,
    version: '0.4.0',
    sideEffects: '仅处理站点广告标记；正文与信息流正文容器受保护。',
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
    version: '0.4.0',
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
    guard: { maxMatches: 10, protect: FEED_SAFE },
    source: SOURCE,
    version: '0.4.0',
    sideEffects: '仅在用户手动开启“非商业普通推荐内容过滤”后生效。',
  },
]);

export class WeiboAdapter extends BaseAdapter {
  constructor(env: AdapterEnvironment) {
    super(site, WEIBO_RULES, env, GATE_PROFILES.weibo);
  }
}
