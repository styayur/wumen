import { describe, expect, it } from 'vitest';
import { createAdapterForSite, getRulesForSite } from '@/adapters';
import type { FeatureFlags } from '@/shared/types';
import { allFeatures } from '../helpers';

function envFor(url: string, features: FeatureFlags = allFeatures()) {
  return { document, features, getUrl: () => url };
}

describe('zhihu adapter', () => {
  it('removes the login wall while keeping the article readable', async () => {
    document.head.innerHTML = '';
    document.body.innerHTML = `
      <div class="Modal-backdrop"></div>
      <div class="signFlowModal"><div class="signFlow">登录知乎</div></div>
      <div class="AppDownloadButton">打开 App</div>
      <div data-ad="1">广告位</div>
      <div class="sponsored">普通推荐</div>
      <div class="sponsored">广告 · 品牌合作</div>
      <article class="RichText" id="answer"><p>这是回答正文。</p></article>
    `;

    const adapter = createAdapterForSite('zhihu', envFor('https://www.zhihu.com/question/1'));
    expect(adapter).not.toBeNull();
    await adapter?.initialize();

    expect(document.querySelector('.signFlowModal')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.querySelector('.Modal-backdrop')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.querySelector('.AppDownloadButton')?.hasAttribute('data-wumen-hidden')).toBe(
      true,
    );
    expect(document.querySelector('[data-ad]')?.hasAttribute('data-wumen-hidden')).toBe(true);

    const [ordinary, sponsored] = Array.from(document.querySelectorAll('.sponsored'));
    expect(ordinary?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(sponsored?.hasAttribute('data-wumen-hidden')).toBe(true);

    const article = document.getElementById('answer');
    expect(article?.hasAttribute('data-wumen-copy')).toBe(true);
    expect(article?.textContent).toContain('这是回答正文');
    expect(document.documentElement.hasAttribute('data-wumen-scroll')).toBe(true);

    adapter?.dispose();
    expect(document.querySelector('[data-wumen-hidden]')).toBeNull();
    expect(document.querySelector('[data-wumen-copy]')).toBeNull();
    expect(document.documentElement.hasAttribute('data-wumen-scroll')).toBe(false);
    expect(document.getElementById('wumen-style')).toBeNull();
  });

  it('respects disabled features', async () => {
    document.body.innerHTML = `
      <div class="signFlowModal">login</div>
      <div data-ad="1">ad</div>
      <article class="RichText">text</article>
    `;
    const adapter = createAdapterForSite(
      'zhihu',
      envFor('https://www.zhihu.com/question/1', allFeatures({ ads: false, copy: false })),
    );
    await adapter?.initialize();

    expect(document.querySelector('.signFlowModal')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.querySelector('[data-ad]')?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(document.querySelector('.RichText')?.hasAttribute('data-wumen-copy')).toBe(false);
    adapter?.dispose();
  });

  it('handles SPA navigation and late-rendered overlays', async () => {
    document.body.innerHTML = '<main id="app"></main>';
    const adapter = createAdapterForSite('zhihu', envFor('https://www.zhihu.com/'));
    await adapter?.initialize();

    document
      .getElementById('app')
      ?.insertAdjacentHTML(
        'beforeend',
        '<div class="signFlowModal" id="late">login</div><article class="RichText" id="late-text">late</article>',
      );

    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(document.getElementById('late')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('late-text')?.hasAttribute('data-wumen-copy')).toBe(true);

    adapter?.dispose();
  });
});

describe('xiaohongshu adapter', () => {
  it('removes login container and mask and restores note copy', async () => {
    document.body.innerHTML = `
      <div class="login-container">登录</div>
      <div class="reds-mask"></div>
      <div class="note-content" id="note">笔记正文</div>
      <div class="download-app">下载小红书</div>
    `;
    const adapter = createAdapterForSite(
      'xiaohongshu',
      envFor('https://www.xiaohongshu.com/explore/abc'),
    );
    await adapter?.initialize();

    expect(document.querySelector('.login-container')?.hasAttribute('data-wumen-hidden')).toBe(
      true,
    );
    expect(document.querySelector('.reds-mask')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('note')?.hasAttribute('data-wumen-copy')).toBe(true);
    expect(document.querySelector('.download-app')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('note')?.textContent).toBe('笔记正文');

    adapter?.dispose();
    expect(document.querySelector('[data-wumen-hidden]')).toBeNull();
  });
});

describe('bilibili adapter', () => {
  it('hides app overlays but leaves the player and danmaku untouched', async () => {
    document.body.innerHTML = `
      <div class="bili-mini-mask"></div>
      <div class="bili-mini-login">登录 Bilibili</div>
      <div class="login-panel-popover">登录后你可以：</div>
      <div id="player"><video id="video"></video><div id="danmaku"></div></div>
      <div class="app-guide">打开客户端观看</div>
      <div class="article-content" id="article">专栏正文</div>
    `;
    const adapter = createAdapterForSite(
      'bilibili',
      envFor('https://www.bilibili.com/video/BV1xx411c7mD'),
    );
    await adapter?.initialize();

    expect(document.querySelector('.bili-mini-mask')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.querySelector('.bili-mini-login')?.hasAttribute('data-wumen-hidden')).toBe(
      true,
    );
    expect(document.querySelector('.login-panel-popover')?.hasAttribute('data-wumen-hidden')).toBe(
      true,
    );
    expect(document.querySelector('.app-guide')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('player')?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(document.getElementById('video')?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(document.getElementById('danmaku')?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(document.getElementById('article')?.hasAttribute('data-wumen-copy')).toBe(true);

    adapter?.dispose();
  });
});

describe('rule catalog', () => {
  it('is consistent for every site', () => {
    for (const siteId of ['zhihu', 'xiaohongshu', 'douyin', 'bilibili', 'weibo'] as const) {
      const rules = getRulesForSite(siteId);
      expect(rules.length).toBeGreaterThan(0);
      const ids = new Set<string>();
      for (const rule of rules) {
        expect(rule.platform).toBe(siteId);
        expect(rule.source.length).toBeGreaterThan(0);
        expect(rule.version).toBe('0.1.0');
        expect(ids.has(rule.id)).toBe(false);
        ids.add(rule.id);
      }
      expect(rules.some((rule) => rule.feature === 'recommend')).toBe(true);
    }
  });
});
