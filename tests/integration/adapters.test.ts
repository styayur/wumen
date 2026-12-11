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
      <div class="TopstoryItem--advertCard" id="advert-card">广告卡片</div>
      <div class="Pc-word" id="pc-word">广告词</div>
      <div class="RichText-MCNLinkCardContainer" id="goods-card">商品推荐</div>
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
    expect(document.getElementById('advert-card')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('pc-word')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('goods-card')?.hasAttribute('data-wumen-hidden')).toBe(true);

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

  it('leaves ordinary modals and their masks alone', async () => {
    document.body.innerHTML = `
      <div class="Modal-backdrop" id="viewer-mask"></div>
      <div class="Modal-wrapper" id="viewer"><img alt="查看图片" /></div>
      <article class="RichText">正文</article>
    `;
    const adapter = createAdapterForSite('zhihu', envFor('https://www.zhihu.com/question/1'));
    await adapter?.initialize();

    expect(document.getElementById('viewer')?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(document.getElementById('viewer-mask')?.hasAttribute('data-wumen-hidden')).toBe(false);

    const diagnostics = adapter?.getDiagnostics();
    expect(diagnostics?.status).toBe('running');
    expect(diagnostics?.page.contentDetected).toBe(true);
    adapter?.dispose();
  });

  it('does not let a page-wide login modal taint an unrelated modal', async () => {
    document.body.innerHTML = `
      <div class="signFlowModal" id="login">登录知乎</div>
      <div class="Modal-backdrop"></div>
      <div class="Modal-wrapper" id="comment-modal">发表评论</div>
      <article class="RichText">正文</article>
    `;
    const adapter = createAdapterForSite('zhihu', envFor('https://www.zhihu.com/question/1'));
    await adapter?.initialize();

    expect(document.getElementById('login')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('comment-modal')?.hasAttribute('data-wumen-hidden')).toBe(false);
    adapter?.dispose();
  });

  it('hides a generic wrapper only when the login dialog is inside it', async () => {
    document.body.innerHTML = `
      <div class="Modal-wrapper" id="login-wrapper">
        <div class="signFlowModal">登录知乎</div>
      </div>
      <article class="RichText">正文</article>
    `;
    const adapter = createAdapterForSite('zhihu', envFor('https://www.zhihu.com/question/1'));
    await adapter?.initialize();

    expect(document.getElementById('login-wrapper')?.hasAttribute('data-wumen-hidden')).toBe(true);
    adapter?.dispose();
  });

  it('reports a restricted page instead of a false success', async () => {
    document.body.innerHTML = '<div class="login-container">安全验证</div><p>请完成验证</p>';
    const adapter = createAdapterForSite('zhihu', envFor('https://www.zhihu.com/signin'));
    await adapter?.initialize();

    const diagnostics = adapter?.getDiagnostics();
    expect(diagnostics?.status).toBe('restricted');
    expect(diagnostics?.statusReason).toBeTruthy();
    adapter?.dispose();
  });

  it('skips a mask whose login modal is absent', async () => {
    document.body.innerHTML = '<div class="Modal-backdrop" id="mask"></div>';
    const adapter = createAdapterForSite('zhihu', envFor('https://www.zhihu.com/question/1'));
    await adapter?.initialize();

    expect(document.getElementById('mask')?.hasAttribute('data-wumen-hidden')).toBe(false);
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

  it('reports the website-login error route as restricted', async () => {
    document.body.innerHTML = '<div class="login-form">登录</div>';
    const adapter = createAdapterForSite(
      'xiaohongshu',
      envFor(
        'https://www.xiaohongshu.com/website-login/error?redirectPath=https%3A%2F%2Fwww.xiaohongshu.com%2Fexplore',
      ),
    );
    await adapter?.initialize();

    const diagnostics = adapter?.getDiagnostics();
    expect(diagnostics?.status).toBe('restricted');
    expect(diagnostics?.statusReason).toBe('restricted-path');
    adapter?.dispose();
  });

  it('does not treat every .desc as note copy', async () => {
    document.body.innerHTML = `
      <div class="desc" id="profile-desc">个人简介</div>
      <div class="note-detail"><div class="desc" id="note-desc">笔记描述</div></div>
    `;
    const adapter = createAdapterForSite(
      'xiaohongshu',
      envFor('https://www.xiaohongshu.com/explore/abc'),
    );
    await adapter?.initialize();

    expect(document.getElementById('profile-desc')?.hasAttribute('data-wumen-copy')).toBe(false);
    expect(document.getElementById('note-desc')?.hasAttribute('data-wumen-copy')).toBe(true);
    adapter?.dispose();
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

describe('weibo adapter', () => {
  it('reports a dedicated login route instead of a false success', async () => {
    document.body.innerHTML = '<div class="login-form">登录微博</div>';
    const adapter = createAdapterForSite('weibo', envFor('https://weibo.com/newlogin?url=home'));
    await adapter?.initialize();

    const diagnostics = adapter?.getDiagnostics();
    expect(diagnostics?.status).toBe('restricted');
    expect(diagnostics?.statusReason).toBe('restricted-path');
    adapter?.dispose();
  });

  it('hides explicitly marked ad slots and keeps the post text', async () => {
    document.body.innerHTML = `
      <div feedtype="ad" id="feed-ad">广告</div>
      <div ad-data="1" id="ad-data">侧栏广告</div>
      <div class="UG_bn_a" id="ug">推广</div>
      <div class="Feed"><div class="WB_text" id="post">普通微博正文</div></div>
    `;
    const adapter = createAdapterForSite('weibo', envFor('https://weibo.com/u/1'));
    await adapter?.initialize();

    expect(document.getElementById('feed-ad')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('ad-data')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('ug')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('post')?.hasAttribute('data-wumen-hidden')).toBe(false);
    adapter?.dispose();
  });
});

describe('bilibili adapter', () => {
  it('hides reviewed ad cards and tracked operational cards only', async () => {
    document.body.innerHTML = `
      <div class="bili-dyn-ads" id="dyn-ad">广告</div>
      <div class="video-page-game-card-small" id="game-ad">游戏推广</div>
      <div class="operate-card" data-target-url="https://cm.doubleclick.net/x" id="tracked">推广</div>
      <div class="operate-card" data-target-url="https://www.bilibili.com/x" id="normal-card">普通运营卡</div>
      <div id="player"><video id="video"></video><div id="danmaku"></div></div>
    `;
    const adapter = createAdapterForSite(
      'bilibili',
      envFor('https://www.bilibili.com/video/BV1xx411c7mD'),
    );
    await adapter?.initialize();

    expect(document.getElementById('dyn-ad')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('game-ad')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('tracked')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('normal-card')?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(document.getElementById('player')?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(document.getElementById('video')?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(document.getElementById('danmaku')?.hasAttribute('data-wumen-hidden')).toBe(false);
    adapter?.dispose();
  });
});

describe('douyin adapter', () => {
  it('hides the sidebar ad iframe but keeps the player and video info', async () => {
    document.body.innerHTML = `
      <div id="videoSideBar"><iframe id="ad-frame"></iframe></div>
      <div id="sliderVideo"><video id="video"></video></div>
      <div data-e2e="video-desc" id="desc">视频描述</div>
    `;
    const adapter = createAdapterForSite('douyin', envFor('https://www.douyin.com/video/1'));
    await adapter?.initialize();

    expect(document.getElementById('ad-frame')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('sliderVideo')?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(document.getElementById('video')?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(document.getElementById('desc')?.hasAttribute('data-wumen-hidden')).toBe(false);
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
        expect(rule.version).toBe('0.3.0');
        expect(ids.has(rule.id)).toBe(false);
        ids.add(rule.id);
      }
      expect(rules.some((rule) => rule.feature === 'recommend')).toBe(true);
    }
  });
});
