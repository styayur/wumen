import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdapterForSite } from '@/adapters';
import type { SiteAdapter } from '@/core/adapter-manager';
import { requireSiteById, matchSiteUrl } from '@/shared/sites';
import type { SocialSiteId } from '@/shared/social-sites';
import { allFeatures } from '../helpers';

const publicContent: Record<SocialSiteId, string> = {
  threads: '<a href="/@a/post/b">Post</a>',
  instagram: '<a href="/a/reel/b/">Reel</a>',
  reddit: '<shreddit-post permalink="/r/test/comments/b">Post</shreddit-post>',
  x: '<article data-testid="tweet"><time>Now</time></article>',
  facebook: '<div role="article">Post</div>',
  quora: '<article><p itemprop="text">Answer</p></article>',
  pinterest: '<a href="/pin/5"><img alt="Landscape"></a>',
  tiktok: '<video></video>',
  linkedin: '<article>Update</article>',
  youtube: '<ytd-watch-flexy><video></video></ytd-watch-flexy>',
  medium: '<article><p>Story</p></article>',
};
const invitation =
  '<h2>Sign up to see more</h2><button>Sign up</button><button aria-label="Close"></button>';
const modal = (content = invitation) =>
  '<div id="prompt" role="dialog" aria-modal="true">' + content + '</div>';
let adapter: SiteAdapter;
beforeEach(() => {
  // jsdom has no layout. Real geometry and hit-testing are covered by Playwright.
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([
    new DOMRect(0, 0, 160, 60),
  ] as unknown as DOMRectList);
});
afterEach(() => {
  adapter?.dispose();
  vi.restoreAllMocks();
});
const loginEntry = '<header><a id="native-entry" href="/login">Log in</a></header>';
async function start(id: SocialSiteId, html: string, route = '', withEntry = true) {
  const site = requireSiteById(id),
    url = site.homepage + route;
  document.body.innerHTML = (withEntry ? loginEntry : '') + html;
  adapter = createAdapterForSite(id, { document, getUrl: () => url, features: allFeatures() })!;
  await adapter.initialize();
}
describe('public surfaces only', () => {
  it.each(['Share', '分享', '共有'])(
    'leaves a user-opened %s control and subsequent dialog alone',
    async (label) => {
      await start('threads', publicContent.threads + '<button id="share"></button>');
      const trigger = document.getElementById('share')!;
      trigger.textContent = label;
      trigger.click();
      document.body.insertAdjacentHTML('beforeend', modal());
      adapter.applyRules();
      expect(document.querySelector('[data-wumen-hidden]')).toBeNull();
    },
  );
  it.each(['auto', 'keyboard', 'pointer'])(
    'distinguishes %s focus in a welcome dialog',
    async (mode) => {
      await start('threads', publicContent.threads);
      const markup = modal(
        '<h2>Join Threads</h2><div tabindex="0" role="button">Continue with Instagram</div>',
      );
      document.body.insertAdjacentHTML('beforeend', markup);
      const trigger = document.querySelector<HTMLElement>('[role=button]')!;
      if (mode === 'keyboard') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
      if (mode === 'pointer')
        trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      trigger.focus();
      adapter.applyRules();
      expect(document.querySelector('#prompt')!.hasAttribute('data-wumen-hidden')).toBe(
        mode === 'auto',
      );
      if (mode === 'auto') trigger.blur();
      adapter.dispose();
      expect(document.activeElement).toBe(trigger);
    },
  );
  it('detects a committed SPA rerender without a navigation event', async () => {
    let url = 'https://www.threads.com/';
    document.body.innerHTML = loginEntry + publicContent.threads + modal();
    adapter = createAdapterForSite('threads', {
      document,
      getUrl: () => url,
      features: allFeatures(),
    })!;
    await adapter.initialize();
    expect(document.querySelector('[data-wumen-hidden]')).not.toBeNull();
    url += 'login';
    document.body.append(document.createElement('div'));
    await vi.waitFor(() => expect(document.querySelector('[data-wumen-hidden]')).toBeNull());
    expect(adapter.getDiagnostics().corePerformance?.generation).toBe(2);
  });
  it.each(Object.keys(publicContent) as SocialSiteId[])(
    'requires independent %s content and a surviving native login route',
    async (id) => {
      const site = requireSiteById(id);
      expect(matchSiteUrl(site.homepage)?.id).toBe(id);
      expect(matchSiteUrl(site.homepage.replace('https:', 'http:'))).toBeNull();
      await start(id, modal(), '', false);
      const prompt = document.getElementById('prompt')!;
      expect(prompt.hasAttribute('data-wumen-hidden')).toBe(false);
      document.body.insertAdjacentHTML('afterbegin', '<main>' + publicContent[id] + '</main>');
      adapter.applyRules();
      expect(prompt.hasAttribute('data-wumen-hidden')).toBe(false);
      document.body.insertAdjacentHTML('afterbegin', loginEntry);
      adapter.applyRules();
      expect(prompt.hasAttribute('data-wumen-hidden')).toBe(true);
      const snapshot = document.body.innerHTML;
      adapter.applyRules();
      expect(document.body.innerHTML).toBe(snapshot);
      document.querySelector('#native-entry')!.remove();
      adapter.applyRules();
      expect(prompt.hasAttribute('data-wumen-hidden')).toBe(false);
      document.body.insertAdjacentHTML('afterbegin', loginEntry);
      adapter.applyRules();
      expect(prompt.hasAttribute('data-wumen-hidden')).toBe(true);
      document.querySelector('main')!.remove();
      adapter.applyRules();
      expect(prompt.hasAttribute('data-wumen-hidden')).toBe(false);
      expect(adapter.getDiagnostics().errors).toEqual([]);
    },
  );
  it.each([
    'See this post · Sign up or log in to see this post',
    'Confirm your age',
    'Age verification',
    'Subscribe to read',
    'Cookie consent',
    '安全验证',
    '年齡確認',
    '年齢確認',
    '有料会員',
    '<iframe></iframe>',
    '<video></video>',
    '<input autocomplete="one-time-code">',
  ])('preserves %s even alongside signup copy', async (extra) => {
    await start('threads', publicContent.threads + modal(invitation + extra));
    expect(document.querySelector('[data-wumen-hidden],[data-wumen-scroll]')).toBeNull();
  });
  it('leaves a sign-in page and locked content alone even with a public preview', async () => {
    await start(
      'instagram',
      '<main>' + publicContent.instagram + '</main>' + modal(),
      'accounts/login/',
    );
    expect(document.querySelector('[data-wumen-hidden]')).toBeNull();
  });
  it('protects focused account fields, an unrelated dialog, and an existing page scroll lock', async () => {
    await start(
      'facebook',
      publicContent.facebook +
        modal('<input type=password>' + invitation) +
        '<div role="dialog" id="editor">Edit draft</div>',
    );
    const editor = document.getElementById('editor')!;
    expect(editor.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(document.querySelector('[data-wumen-scroll]')).toBeNull();
    const prompt = document.getElementById('prompt')!;
    expect(prompt.hasAttribute('data-wumen-hidden')).toBe(false);
    prompt.innerHTML = '<input type=password>';
    adapter.applyRules();
    const input = document.querySelector('input')!;
    input.focus();
    expect(document.activeElement).toBe(input);
    prompt.insertAdjacentHTML('beforeend', invitation);
    adapter.applyRules();
    expect(document.querySelector('[data-wumen-hidden]')).toBeNull();
  });
  it('preserves signed-in controls, the original login link and a normal download', async () => {
    await start(
      'reddit',
      publicContent.reddit +
        '<nav><a href="/login">Log in</a></nav><aside>Account <button>Log out</button></aside><article>Sign up to see more<button>Sign up</button></article>' +
        modal('<button>Download image</button>'),
    );
    expect(document.querySelector('[data-wumen-hidden]')).toBeNull();
  });
  it('recognizes Traditional Chinese invitations and Japanese app prompts under class churn', async () => {
    await start(
      'reddit',
      publicContent.reddit + modal('立即註冊<button>註冊</button><button>關閉</button>'),
    );
    const el = document.getElementById('prompt')!;
    expect(el.hasAttribute('data-wumen-hidden')).toBe(true);
    for (let i = 0; i < 4; i++) {
      el.className = 'css-' + Math.random().toString(36).slice(2);
      el.innerHTML =
        '<section><div>アプリで続き<button>アプリで開く</button><button>閉じる</button></div></section>';
      adapter.applyRules();
      expect(
        adapter.getDiagnostics().ruleStats.some((s) => s.ruleId === 'reddit-app-download'),
      ).toBe(true);
    }
    el.innerHTML = '<button>Manage account</button>';
    adapter.applyRules();
    expect(el.hasAttribute('data-wumen-hidden')).toBe(false);
  });
  it.each([
    ['Threadsでもっと発信しよう', 'Instagramでログイン'],
    ['加入 Threads 即可分享想法', '使用 Instagram 帳號繼續'],
  ])(
    'recognizes the localized Threads welcome and preserves its login entry for %s',
    async (copy, action) => {
      await start(
        'threads',
        publicContent.threads +
          '<nav><button>' +
          action +
          '</button></nav>' +
          modal('<h2>' + copy + '</h2><button>' + action + '</button>'),
      );
      expect(document.querySelector('#prompt')!.hasAttribute('data-wumen-hidden')).toBe(true);
      expect(document.querySelector('nav button')!.closest('[data-wumen-hidden]')).toBeNull();
      document
        .querySelector('nav button')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
      document
        .querySelector('#prompt')!
        .insertAdjacentHTML(
          'beforeend',
          '<form><input type="password"><button aria-label="Close"></button></form>',
        );
      adapter.applyRules();
      expect(document.querySelector('[data-wumen-hidden]')).toBeNull();
    },
  );

  it.each([
    ['註冊以確保不錯過最新消息', '註冊', '關閉', '查看此貼文，註冊或登入以查看文章'],
    [
      '登録して、投稿を見逃さないようにしよう',
      'ログイン',
      '閉じる',
      'この投稿を見るには、ログインしてください',
    ],
  ])(
    'restores the Instagram dialog reused for a required detail login in %s',
    async (pitch, action, close, required) => {
      const controls =
        '<button>' + action + '</button><button aria-label="' + close + '"></button>';
      await start(
        'instagram',
        '<main>' + publicContent.instagram + '</main>' + modal(pitch + controls),
      );
      const prompt = document.querySelector('#prompt')!;
      expect(prompt.hasAttribute('data-wumen-hidden')).toBe(true);
      prompt.innerHTML = required + controls;
      adapter.applyRules();
      expect(document.querySelector('[data-wumen-hidden],[data-wumen-scroll]')).toBeNull();
    },
  );

  it('releases all attributes on interruption and ignores later changes', async () => {
    await start('threads', publicContent.threads + modal());
    const prompt = document.getElementById('prompt')!;
    expect(prompt.hasAttribute('data-wumen-hidden')).toBe(true);
    adapter.dispose();
    expect(
      document.querySelector('[data-wumen-hidden],[data-wumen-scroll],style[data-wumen-owner]'),
    ).toBeNull();
    prompt.className = 'after';
    adapter.applyRules();
    expect(adapter.getDiagnostics().resourceCounters?.ledgerEntries).toBe(0);
    expect(prompt.hasAttribute('data-wumen-hidden')).toBe(false);
  });
});
