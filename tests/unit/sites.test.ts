import { describe, expect, it } from 'vitest';
import {
  getSiteByHostname,
  getSiteById,
  matchSiteUrl,
  SITE_MATCH_PATTERNS,
  requireSiteById,
} from '@/shared/sites';

describe('site registry', () => {
  it('contains the six shipped sites', () => {
    for (const id of ['zhihu', 'xiaohongshu', 'douyin', 'bilibili', 'weibo', 'rednote'] as const) {
      expect(getSiteById(id)?.id).toBe(id);
    }
  });

  it('returns null for unknown ids', () => {
    expect(getSiteById('example')).toBeNull();
  });

  it('throws from requireSiteById for unknown ids', () => {
    // @ts-expect-error deliberate invalid id
    expect(() => requireSiteById('example')).toThrow(/Missing site definition/);
  });

  it('matches exact hosts and subdomains', () => {
    expect(getSiteByHostname('zhihu.com')?.id).toBe('zhihu');
    expect(getSiteByHostname('www.zhihu.com')?.id).toBe('zhihu');
    expect(getSiteByHostname('WWW.ZHIHU.COM')?.id).toBe('zhihu');
    expect(getSiteByHostname('x.www.xiaohongshu.com')?.id).toBe('xiaohongshu');
  });

  it('rejects lookalike hosts', () => {
    expect(getSiteByHostname('notzhihu.com')).toBeNull();
    expect(getSiteByHostname('zhihu.com.example.com')).toBeNull();
    expect(getSiteByHostname('example.com')).toBeNull();
  });

  it('matches only http(s) URLs', () => {
    expect(matchSiteUrl('https://www.zhihu.com/question/1')?.id).toBe('zhihu');
    expect(matchSiteUrl('http://www.bilibili.com/video/BV1')?.id).toBe('bilibili');
    expect(matchSiteUrl('ftp://www.zhihu.com/file')).toBeNull();
    expect(matchSiteUrl('chrome://extensions')).toBeNull();
    expect(matchSiteUrl('not a url')).toBeNull();
  });

  it('exposes the reviewed origin set without <all_urls>', () => {
    expect(SITE_MATCH_PATTERNS).toHaveLength(13);
    expect(SITE_MATCH_PATTERNS).toEqual([
      '*://www.zhihu.com/*',
      '*://zhuanlan.zhihu.com/*',
      '*://www.xiaohongshu.com/*',
      '*://www.douyin.com/*',
      '*://www.bilibili.com/*',
      '*://space.bilibili.com/*',
      '*://live.bilibili.com/*',
      '*://t.bilibili.com/*',
      '*://search.bilibili.com/*',
      '*://weibo.com/*',
      '*://s.weibo.com/*',
      'https://rednote.com/*',
      'https://www.rednote.com/*',
    ]);
    expect(SITE_MATCH_PATTERNS).not.toContain('<all_urls>');
    for (const pattern of SITE_MATCH_PATTERNS) {
      expect(pattern).toMatch(/^(https?|\*):\/\//);
    }
  });
});
