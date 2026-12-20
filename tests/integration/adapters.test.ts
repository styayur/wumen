import { describe, expect, it } from 'vitest';
import { createAdapterForSite, getRulesForSite } from '@/adapters';
import type { FeatureFlags } from '@/shared/types';
import { allFeatures } from '../helpers';

function envFor(url: string, features: FeatureFlags = allFeatures()) {
  return { document, features, getUrl: () => url };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
    await wait(1700);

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
    await wait(1700);

    const diagnostics = adapter?.getDiagnostics();
    expect(diagnostics?.status).toBe('restricted');
    expect(diagnostics?.statusReason).toContain('auth-required');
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
    await wait(1700);

    const diagnostics = adapter?.getDiagnostics();
    expect(diagnostics?.status).toBe('restricted');
    expect(diagnostics?.statusReason).toContain('auth-required');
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

  it('restores native player preferences on gate deny and reapplies on allow', async () => {
    document.body.innerHTML = `
      <div data-e2e="feed-active-video"><div class="xgplayer"><video src="a.mp4"></video>
        <div class="xgplayer-immersive-switch-setting"><button class="xg-switch" id="clear" aria-checked="false"></button></div>
        <button data-e2e="danmaku-switch" id="danmaku" aria-checked="true"></button>
      </div></div>
    `;
    const counters = { clear: { total: 0 }, danmaku: { total: 0 } };
    for (const id of ['clear', 'danmaku'] as const) {
      const button = document.getElementById(id);
      button?.addEventListener('click', () => {
        counters[id].total += 1;
        button.setAttribute(
          'aria-checked',
          button.getAttribute('aria-checked') === 'true' ? 'false' : 'true',
        );
      });
    }
    const adapter = createAdapterForSite(
      'douyin',
      envFor('https://www.douyin.com/jingxuan?modal_id=7710845137894608147'),
    );
    await adapter?.initialize();

    const clear = () => document.getElementById('clear')!;
    const danmaku = () => document.getElementById('danmaku')!;
    expect(clear().getAttribute('aria-checked')).toBe('true');
    expect(danmaku().getAttribute('aria-checked')).toBe('false');
    expect(adapter?.getDiagnostics().corePerformance?.gateAllowed).toBe(true);

    document.body.insertAdjacentHTML(
      'beforeend',
      '<div id="login-full-panel-x"><div>请登录</div></div>',
    );
    await wait(320);
    expect(adapter?.getDiagnostics().corePerformance?.gateAllowed).toBe(false);
    expect(adapter?.getDiagnostics().gate?.gateType).toBe('auth-required');
    expect(clear().getAttribute('aria-checked')).toBe('false');
    expect(danmaku().getAttribute('aria-checked')).toBe('true');

    document.getElementById('login-full-panel-x')?.remove();
    await wait(320);
    expect(adapter?.getDiagnostics().corePerformance?.gateAllowed).toBe(true);
    expect(adapter?.getDiagnostics().gate?.gateType).toBe('none');
    expect(clear().getAttribute('aria-checked')).toBe('true');
    expect(danmaku().getAttribute('aria-checked')).toBe('false');
    expect(counters.clear.total).toBe(3);
    expect(counters.danmaku.total).toBe(3);
    adapter?.dispose();
  });
});

describe('rednote adapter', () => {
  it('owns its login, mask and copy rules without touching verification UI', async () => {
    document.body.innerHTML = `
      <div class="login-container">登录</div>
      <div class="reds-mask"></div>
      <div id="redcaptcha">安全验证</div>
      <div class="note-content" id="note">RedNote 笔记正文内容</div>
      <div class="open-app-btn">打开 App</div>
    `;
    const adapter = createAdapterForSite('rednote', envFor('https://www.rednote.com/explore/abc'));
    await adapter?.initialize();

    expect(document.querySelector('.login-container')?.hasAttribute('data-wumen-hidden')).toBe(
      true,
    );
    expect(document.querySelector('.reds-mask')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('redcaptcha')?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(document.getElementById('note')?.hasAttribute('data-wumen-copy')).toBe(true);
    expect(document.querySelector('.open-app-btn')?.hasAttribute('data-wumen-hidden')).toBe(true);
    adapter?.dispose();
  });

  it('shows the restricted view for a captcha page without content', async () => {
    document.body.innerHTML = '<div id="redcaptcha">安全验证</div>';
    const adapter = createAdapterForSite(
      'rednote',
      envFor('https://www.rednote.com/website-login/captcha?redirectPath=%2Fexplore'),
    );
    await adapter?.initialize();
    await wait(1900);

    const diagnostics = adapter?.getDiagnostics();
    expect(diagnostics?.status).toBe('restricted');
    expect(diagnostics?.gate?.gateType).toBe('captcha');
    expect(diagnostics?.gate?.content).toBe('empty');
    expect(diagnostics?.gate?.restrictedViewShown).toBe(true);
    const host = document.querySelector('[data-wumen-restricted]');
    expect(host).not.toBeNull();
    expect(host?.shadowRoot?.querySelector('p')?.textContent?.length).toBeGreaterThan(0);

    adapter?.dispose();
    expect(document.querySelector('[data-wumen-restricted]')).toBeNull();
  });

  it('resolves a native soft login while keeping the note', async () => {
    document.body.innerHTML = `
      <div class="note-content" id="note">${'RedNote 正文'.repeat(8)}</div>
      <div class="login-container" id="login">
        <button class="close-button" id="close">×</button>
      </div>
    `;

    const adapter = createAdapterForSite('rednote', envFor('https://www.rednote.com/explore/abc'));
    await adapter?.initialize();
    await wait(1900);

    const login = document.getElementById('login');
    expect(login === null || login.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('note')).not.toBeNull();
    expect(adapter?.getDiagnostics().gate?.restrictedViewShown).toBe(false);
    expect(adapter?.getDiagnostics().status).toBe('running');
    adapter?.dispose();
    expect(document.querySelector('[data-wumen-hidden]')).toBeNull();
    expect(document.getElementById('note')).not.toBeNull();
  });

  it('hides the app promo through the gate while the feed stays usable', async () => {
    document.body.innerHTML = `
      <div class="note-item">第一条笔记的完整内容</div>
      <div class="note-item">第二条笔记的完整内容</div>
      <button class="open-app-btn">打开 App</button>
    `;
    const adapter = createAdapterForSite('rednote', envFor('https://www.rednote.com/explore'));
    await adapter?.initialize();
    await wait(1900);

    const promo = document.querySelector('.open-app-btn');
    expect(
      promo?.hasAttribute('data-wumen-gate-promo') || promo?.hasAttribute('data-wumen-hidden'),
    ).toBe(true);
    expect(document.querySelectorAll('.note-item')).toHaveLength(2);
    expect(document.querySelector('[data-wumen-restricted]')).toBeNull();
    adapter?.dispose();
    expect(document.querySelector('[data-wumen-gate-promo]')).toBeNull();
    expect(document.querySelector('[data-wumen-gate-style]')).toBeNull();
    expect(document.querySelector('[data-wumen-hidden]')).toBeNull();
  });
});

describe('rule catalog', () => {
  it('is consistent for every site', () => {
    for (const siteId of [
      'zhihu',
      'xiaohongshu',
      'douyin',
      'bilibili',
      'weibo',
      'rednote',
    ] as const) {
      const rules = getRulesForSite(siteId);
      expect(rules.length).toBeGreaterThan(0);
      const ids = new Set<string>();
      for (const rule of rules) {
        expect(rule.platform).toBe(siteId);
        expect(rule.source.length).toBeGreaterThan(0);
        if (rule.id === 'bilibili-login-modal') {
          expect(rule.version).toBe('0.8.0-dev.4');
          expect(rule.guard?.protect).toContain('.bili-header *');
        } else if (rule.id === 'bilibili-nav-login-promo') {
          expect(rule.version).toBe('0.8.0-dev.4');
          expect(rule.selector).toBe('.login-tip');
          expect(rule.guard?.requireAny?.[0]).toContain('.header-avatar-unlogin-wrap');
        } else expect(['0.4.0', '0.5.0']).toContain(rule.version);
        expect(ids.has(rule.id)).toBe(false);
        ids.add(rule.id);
      }
      expect(rules.some((rule) => rule.feature === 'recommend')).toBe(true);
    }
  });
});
