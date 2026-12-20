import { getSiteById } from '@/shared/sites';
import { BaseAdapter, type AdapterEnvironment, type SiteAdapter } from '@/core/adapter-manager';
import type { Rule, SiteId } from '@/shared/types';
import { BilibiliAdapter, BILIBILI_RULES } from './bilibili';
import { DouyinAdapter, DOUYIN_RULES } from './douyin';
import { RedNoteAdapter, REDNOTE_RULES } from './rednote';
import { WEIBO_RULES, WeiboAdapter } from './weibo';
import { XIAOHONGSHU_RULES, XiaohongshuAdapter } from './xiaohongshu';
import { ZHIHU_RULES, ZhihuAdapter } from './zhihu';

const RULE_CATALOG: Partial<Record<SiteId, readonly Rule[]>> = {
  zhihu: ZHIHU_RULES,
  xiaohongshu: XIAOHONGSHU_RULES,
  douyin: DOUYIN_RULES,
  bilibili: BILIBILI_RULES,
  weibo: WEIBO_RULES,
  rednote: REDNOTE_RULES,
};

export function getRulesForSite(siteId: SiteId): readonly Rule[] {
  return RULE_CATALOG[siteId] ?? [];
}

export function createAdapterForSite(siteId: SiteId, env: AdapterEnvironment): SiteAdapter | null {
  switch (siteId) {
    case 'zhihu':
      return new ZhihuAdapter(env);
    case 'xiaohongshu':
      return new XiaohongshuAdapter(env);
    case 'douyin':
      return new DouyinAdapter(env);
    case 'bilibili':
      return new BilibiliAdapter(env);
    case 'weibo':
      return new WeiboAdapter(env);
    case 'rednote':
      return new RedNoteAdapter(env);
    default: {
      const site = getSiteById(siteId);
      return site?.semanticPrompts ? new BaseAdapter(site, [], env) : null;
    }
  }
}

export { ZHIHU_RULES } from './zhihu';
export { XIAOHONGSHU_RULES } from './xiaohongshu';
export { DOUYIN_RULES } from './douyin';
export { BILIBILI_RULES } from './bilibili';
export { WEIBO_RULES } from './weibo';
export { REDNOTE_RULES } from './rednote';
