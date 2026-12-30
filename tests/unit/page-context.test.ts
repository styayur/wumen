import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { classifyPageRoute, resolvePageContext, watchRoutes } from '@/core/page-context';
import type { PageType } from '@/core/page-context';
import type { SiteId } from '@/shared/types';

function fixture(name: string): Document {
  return parse(readFileSync(resolve('tests/fixtures', `${name}.html`), 'utf8'));
}

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

const BILI_HOME = 'https://www.bilibili.com/';
const BILI_VIDEO = `${BILI_HOME}video/BV1xx411c7mD`;
const BILI_SEARCH = 'https://search.bilibili.com/all?keyword=music';
const BILI_LIVE = 'https://live.bilibili.com/42';
const DOUYIN_HOME = 'https://www.douyin.com/';

const routes: [SiteId, string, PageType][] = [
  ['bilibili', BILI_HOME, 'home'],
  ['bilibili', BILI_SEARCH, 'search'],
  ['bilibili', BILI_VIDEO, 'player'],
  ['bilibili', BILI_LIVE, 'live'],
  ['bilibili', 'https://live.bilibili.com/', 'live'],
  ['bilibili', 'https://t.bilibili.com/', 'feed'],
  ['bilibili', 'https://space.bilibili.com/123', 'profile'],
  ['tiktok', 'https://www.tiktok.com/explore', 'feed'],
  ['tiktok', 'https://www.tiktok.com/foryou', 'feed'],
  ['linkedin', 'https://www.linkedin.com/posts/example', 'detail'],
  ['medium', 'https://medium.com/@example/post-123456789abcd', 'detail'],
  ['youtube', 'https://www.youtube.com/watch?v=public', 'detail'],
  ['douyin', DOUYIN_HOME, 'home'],
  ['douyin', `${DOUYIN_HOME}video/1`, 'player'],
  ['douyin', `${DOUYIN_HOME}jingxuan`, 'feed'],
  ['douyin', `${DOUYIN_HOME}jingxuan?modal_id=7710845137894608147`, 'player'],
  ['douyin', `${DOUYIN_HOME}live/123`, 'live'],
  ['zhihu', 'https://www.zhihu.com/question/1', 'detail'],
  ['zhihu', 'https://zhuanlan.zhihu.com/p/1', 'detail'],
  ['xiaohongshu', 'https://www.xiaohongshu.com/explore/abc123', 'detail'],
  ['rednote', 'https://www.rednote.com/zh/discovery/item/6688aabbccdd', 'detail'],
  ['rednote', 'https://www.rednote.com/zh/website-login/captcha?redirectPath=%2Fexplore', 'login'],
  ['weibo', 'https://weibo.com/u/1', 'profile'],
  ['weibo', 'https://s.weibo.com/weibo?q=music', 'search'],
  ['bilibili', 'https://api.bilibili.com/video/BV1', 'unknown'],
  ['bilibili', 'https://www.bilibili.com.example.org/video/BV1', 'unknown'],
  ['bilibili', `${BILI_HOME}video`, 'unknown'],
  ['douyin', `${DOUYIN_HOME}live-preview`, 'unknown'],
  ['weibo', 'not a URL', 'unknown'],
];

describe('classifyPageRoute', () => {
  it.each(routes)('classifies %s %s as %s', (site, url, pageType) => {
    expect(classifyPageRoute(site, url).pageType).toBe(pageType);
  });

  it('keeps query and hash in route identity, without URL credentials', () => {
    const first = classifyPageRoute('bilibili', `${BILI_VIDEO}?p=1#top`);
    expect(classifyPageRoute('bilibili', `${BILI_VIDEO}?p=2#top`).routeKey).not.toBe(
      first.routeKey,
    );
    expect(classifyPageRoute('bilibili', `${BILI_VIDEO}?p=1#notes`).routeKey).not.toBe(
      first.routeKey,
    );
    expect(
      classifyPageRoute('bilibili', 'https://user:pass@www.bilibili.com/video/1').routeKey,
    ).toBe('https://www.bilibili.com/video/1');
  });
});

describe('resolvePageContext', () => {
  it('resolves before body or documentElement exist, then rediscovers mounted content', () => {
    const doc = parse('');
    doc.body.remove();
    expect(resolvePageContext(doc, 'bilibili', BILI_VIDEO, 3)).toMatchObject({
      siteId: 'bilibili',
      generation: 3,
      pageType: 'player',
      routeKey: BILI_VIDEO,
      root: doc.documentElement,
      content: null,
      player: null,
      feed: null,
      state: 'pending',
      capabilities: [],
    });
    const html = doc.documentElement;
    html.remove();
    expect(resolvePageContext(doc, 'bilibili', BILI_VIDEO, 3).root).toBeNull();
    doc.append(html);
    const body = html.appendChild(doc.createElement('body'));
    body.innerHTML = '<main><video></video></main>';
    const page = resolvePageContext(doc, 'bilibili', BILI_VIDEO, 3);
    expect(page.state).toBe('ready');
    expect(page.root).toBe(doc.querySelector('main'));
    expect(page.player).toBe(doc.querySelector('video'));
    expect(page.generation).toBe(3);
  });

  it('selects the Bilibili homepage feed and the video player from their fixtures', () => {
    const home = fixture('bilibili-feed');
    const homePage = resolvePageContext(home, 'bilibili', BILI_HOME, 1);
    expect(homePage.root).toBe(home.getElementById('recommend'));
    expect(homePage.feed).toBe(homePage.root);
    expect(homePage.player).toBeNull();
    expect(homePage.capabilities).toContain('live');

    const video = fixture('bilibili');
    const videoPage = resolvePageContext(video, 'bilibili', BILI_VIDEO, 2);
    expect(videoPage.player).toBe(video.getElementById('bilibili-player'));
    expect(videoPage.content).toBe(videoPage.player);
    expect(videoPage.feed).toBeNull();
    expect(videoPage.capabilities).toEqual(expect.arrayContaining(['live', 'video']));
  });

  it('uses the body rather than treating a recommendation card as a feed root', () => {
    const doc = parse('<div class="feed-card">Recommendation</div>');
    const page = resolvePageContext(doc, 'bilibili', BILI_HOME, 1);
    expect(page.root).toBe(doc.body);
    expect(page.content).toBe(doc.querySelector('.feed-card'));
    expect(page.feed).toBeNull();
  });

  it('does not mistake home recommendations or a sidebar player for search results', () => {
    const doc = fixture('bilibili-feed');
    doc.body.insertAdjacentHTML('beforeend', '<div id="bilibili-player"><video></video></div>');
    expect(resolvePageContext(doc, 'bilibili', BILI_SEARCH, 1)).toMatchObject({
      pageType: 'search',
      state: 'pending',
      feed: null,
      capabilities: [],
    });
    const results = doc.createElement('section');
    results.className = 'search-content';
    doc.body.append(results);
    const page = resolvePageContext(doc, 'bilibili', BILI_SEARCH, 1);
    expect(page.feed).toBe(results);
    expect(page.player).toBeNull();
    expect(page.capabilities).toContain('live');
  });

  it('keeps a live destination separate from live filtering and ordinary video', () => {
    const doc = fixture('bilibili');
    expect(resolvePageContext(doc, 'bilibili', BILI_LIVE, 1)).toMatchObject({
      pageType: 'live',
      player: null,
      state: 'pending',
    });
    const live = doc.createElement('div');
    live.id = 'live-player';
    doc.body.append(live);
    const page = resolvePageContext(doc, 'bilibili', BILI_LIVE, 1);
    expect(page.player).toBe(live);
    expect(page.capabilities).not.toContain('live');
    expect(page.capabilities).not.toContain('video');
  });

  it.each([DOUYIN_HOME, `${DOUYIN_HOME}video/1`])(
    'finds the Douyin fixture player at %s',
    (url) => {
      const doc = fixture('douyin');
      const page = resolvePageContext(doc, 'douyin', url, 1);
      expect(page.player).toBe(doc.getElementById('sliderVideo'));
      expect(page.capabilities).toContain('player');
    },
  );

  it('keeps the Douyin modal player and its sibling description in the root', () => {
    const doc = fixture('douyin-player');
    const url = `${DOUYIN_HOME}jingxuan?modal_id=7710845137894608147`;
    const page = resolvePageContext(doc, 'douyin', url, 1);
    expect(page.player).toBe(doc.getElementById('player-container'));
    expect(page.content).toBe(doc.getElementById('video-desc'));
    expect(page.root).toBe(doc.body);
    expect(page.capabilities).toContain('player');

    page.player?.querySelector('video')?.remove();
    expect(resolvePageContext(doc, 'douyin', url, 1).capabilities).not.toContain('player');
    expect(resolvePageContext(doc, 'douyin', `${DOUYIN_HOME}live/1`, 2).player).toBeNull();
  });

  it.each<[SiteId, string, string, string]>([
    ['zhihu', 'https://www.zhihu.com/question/1', 'zhihu', '#answer-body'],
    ['xiaohongshu', 'https://www.xiaohongshu.com/explore/abc123', 'xiaohongshu', '#note-body'],
    ['rednote', 'https://www.rednote.com/zh', 'rednote-zh-feed', '#feeds'],
    ['weibo', 'https://weibo.com/u/1', 'weibo', '.Feed'],
  ])('discovers scoped content for %s despite login UI', (site, url, name, selector) => {
    const doc = fixture(name);
    const page = resolvePageContext(doc, site, url, 1);
    expect(page.content).toBe(doc.querySelector(selector));
    expect(page.state).toBe('ready');
  });

  it('does not activate capabilities for unknown or login routes with stale DOM', () => {
    const doc = fixture('zhihu');
    for (const [path, pageType] of [
      ['/signin', 'login'],
      ['/settings', 'unknown'],
    ]) {
      expect(resolvePageContext(doc, 'zhihu', `https://www.zhihu.com${path}`, 1)).toMatchObject({
        pageType,
        content: null,
        player: null,
        feed: null,
        capabilities: [],
      });
    }
  });
});

describe('watchRoutes', () => {
  it('emits only changed committed URLs, deduplicates events and releases all listeners', () => {
    const navigation = new EventTarget();
    const original = Object.getOwnPropertyDescriptor(window, 'navigation');
    Object.defineProperty(window, 'navigation', { configurable: true, value: navigation });
    const { pushState, replaceState } = window.history;
    const callback = vi.fn();
    let url = BILI_HOME;
    const release = watchRoutes(document, () => url, callback);

    try {
      expect(callback).not.toHaveBeenCalled();
      const proposal = Object.assign(new Event('navigate'), { destination: { url: BILI_VIDEO } });
      navigation.dispatchEvent(proposal);
      navigation.dispatchEvent(new Event('navigateerror'));
      expect(callback).not.toHaveBeenCalled();

      url = BILI_VIDEO;
      navigation.dispatchEvent(new Event('currententrychange'));
      navigation.dispatchEvent(new Event('navigatesuccess'));
      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(callback.mock.calls).toEqual([[BILI_VIDEO]]);

      url = BILI_SEARCH;
      navigation.dispatchEvent(new Event('navigatesuccess'));
      url = BILI_HOME;
      window.dispatchEvent(new PopStateEvent('popstate'));
      url = `${BILI_HOME}#top`;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      expect(callback.mock.calls).toEqual([[BILI_VIDEO], [BILI_SEARCH], [BILI_HOME], [url]]);
      expect(window.history.pushState).toBe(pushState);
      expect(window.history.replaceState).toBe(replaceState);

      release();
      release();
      url = BILI_LIVE;
      navigation.dispatchEvent(new Event('currententrychange'));
      navigation.dispatchEvent(new Event('navigatesuccess'));
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      expect(callback).toHaveBeenCalledTimes(4);
    } finally {
      release();
      if (original) Object.defineProperty(window, 'navigation', original);
      else Reflect.deleteProperty(window, 'navigation');
    }
  });

  it('is a no-op for documents without a window', () => {
    const getUrl = vi.fn(() => BILI_HOME);
    const callback = vi.fn();
    watchRoutes(parse(''), getUrl, callback)();
    expect(getUrl).not.toHaveBeenCalled();
    expect(callback).not.toHaveBeenCalled();
  });
});
