import { afterEach, expect, it, vi } from 'vitest';
import { inspectContent } from '@/core/content';
import { classifyPageRoute, resolvePageContext } from '@/core/page-context';
import { planFor } from '@/core/page-context/capabilities';
import { requireSiteById, SITE_DEFINITIONS } from '@/shared/sites';
import { createAdapterForSite } from '@/adapters';
import { GATE_PROFILES } from '@/adapters/gates';
import { allFeatures } from '../helpers';
import { normalizeFeatures } from '@/core/settings';

it('isolates a local challenge while preserving the public player', async () => {
  document.body.innerHTML =
    '<main><video></video></main><div data-e2e="comment-list"><div id="captcha_container">安全验证</div></div>';
  const adapter = createAdapterForSite('douyin', {
    document,
    features: allFeatures(),
    getUrl: () => base + 'video/42',
  })!;
  await adapter.initialize();
  try {
    expect(adapter.getDiagnostics().corePerformance?.gateAllowed).toBe(true);
    expect(adapter.getDiagnostics().gate?.restrictedViewShown).toBe(false);
    expect(document.querySelector('#captcha_container')!.hasAttribute('data-wumen-hidden')).toBe(
      false,
    );
  } finally {
    adapter.dispose();
  }
});

const dy = requireSiteById('douyin');
const base = dy.homepage;
const profile = base + 'user/demo';
const inspect = () => inspectContent(document, dy, 'profile');
const probe = GATE_PROFILES.douyin.contentProbe;
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

it('does not count a profile decoration as a playable work, even with a decoded frame', () => {
  document.body.innerHTML =
    '<header><video></video></header><section data-e2e="user-detail"><video></video></section><div data-e2e="video-desc">unrelated description</div>';
  for (const video of document.querySelectorAll('video'))
    Object.defineProperty(video, 'readyState', { value: 4 });
  expect(probe.inspect(document, profile, 'profile').availability).toBe('empty');
  expect(inspect().state).toBe('UNKNOWN');
  expect(resolvePageContext(document, 'douyin', profile, 1).player).toBeNull();
  document.querySelector('section')!.innerHTML = '<h1>Public author</h1>';
  expect(inspect()).toMatchObject({
    state: 'PARTIAL',
    regions: { works: 'UNKNOWN', author: 'AVAILABLE' },
  });
  expect(probe.inspect(document, profile, 'profile').availability).toBe('partial');
});
it.each([
  ['暂无作品', 'EMPTY'],
  ['加载失败，点击重试', 'LOAD_FAILED'],
  ['登录后查看作品', 'LOGIN_REQUIRED'],
  ['加载中', 'LOADING'],
  ['', 'UNKNOWN'],
])('requires explicit list evidence for %s', (message, expected) => {
  document.body.innerHTML =
    '<section data-e2e="user-post-list"><div role="status">' + message + '</div></section>';
  expect(inspect().regions.works).toBe(expected);
  expect(inspect().state).toBe(expected);
});
it('keeps work cards and the native pagination requirement through a retry and sign in', async () => {
  document.body.innerHTML =
    '<section data-e2e="user-post-list"><a href="/video/1234">public post</a><div class="login-panel" data-e2e="pagination">登录后查看更多作品</div></section>';
  const adapter = createAdapterForSite('douyin', {
    document,
    features: allFeatures(),
    getUrl: () => profile,
  })!;
  await adapter.initialize();
  try {
    const next = document.querySelector('div')!;
    expect(inspect()).toMatchObject({
      state: 'PARTIAL',
      regions: { works: 'AVAILABLE', pagination: 'LOGIN_REQUIRED' },
    });
    expect(adapter.getDiagnostics()).toMatchObject({
      status: 'running',
      gate: { content: 'ready', restrictedViewShown: false },
    });
    expect(getComputedStyle(next).display).not.toBe('none');
    next.textContent = '加载失败';
    adapter.applyRules();
    expect(inspect().regions.pagination).toBe('LOAD_FAILED');
    next.innerHTML = '<button>加载更多</button>';
    expect(inspect().state).toBe('AVAILABLE');
    expect(JSON.stringify(inspect())).not.toMatch(/1234|public post/);
  } finally {
    adapter.dispose();
  }
});
it('separates a ready player, gated comments and unavailable recommendations', () => {
  document.body.innerHTML =
    '<div data-e2e="player-container"><video></video></div><section data-e2e="comment-list"><div role="status">登录后可查看评论</div></section>';
  Object.defineProperty(document.querySelector('video'), 'readyState', { value: 2 });
  expect(inspectContent(document, dy, 'player')).toMatchObject({
    state: 'PARTIAL',
    regions: { comments: 'LOGIN_REQUIRED', player: 'AVAILABLE', feed: 'UNKNOWN' },
  });
});
it('does not interpret hidden failures or comments quoting status text as barriers', () => {
  document.body.innerHTML =
    '<main><section data-e2e="comment-list"><div data-e2e="comment-item">登录后查看</div><div role="status" hidden>加载失败</div></section></main>';
  expect(inspectContent(document, dy, 'player').regions.comments).toBe('AVAILABLE');
  expect(inspectContent(document, dy, 'player').state).toBe('UNKNOWN');
});
it('distinguishes an unidentified, populated layout from an empty mount', () => {
  document.body.innerHTML = '<main><section></section></main>';
  expect(inspect().state).toBe('UNKNOWN');
  document.querySelector('section')!.textContent = 'x'.repeat(150);
  expect(inspect().state).toBe('LAYOUT_CHANGED');
});
it('limits a nonresponsive close control to a single invocation and yields to challenges', async () => {
  vi.useFakeTimers();
  document.body.innerHTML =
    '<div id="sliderVideo"><video></video></div><div id="login-panel"><button class="login-panel-close">关闭</button></div>';
  const handle = vi.fn();
  document.querySelector('button')!.addEventListener('click', handle);
  const adapter = createAdapterForSite('douyin', {
    document,
    features: allFeatures(),
    getUrl: () => base + 'video/123',
  })!;
  await adapter.initialize();
  try {
    await vi.advanceTimersByTimeAsync(2500);
    adapter.applyRules();
    expect(handle).toHaveBeenCalledTimes(1);
    document.body.innerHTML = '<section id="captcha_container"><button>验证</button></section>';
    adapter.applyRules();
    expect(adapter.getDiagnostics().gate?.restrictedViewShown).toBe(false);
  } finally {
    adapter.dispose();
  }
});
it.each([
  ['user/demo?modal_id=123', 'player', 'video'],
  ['note/123', 'detail', 'note'],
  ['search/a', 'search', 'search'],
  ['live/1', 'live', 'live'],
  ['recommend', 'feed', 'feed'],
  ['user/demo', 'profile', 'profile'],
])('shares route recognition for %s', (path, page, gate) => {
  expect(classifyPageRoute('douyin', base + path).pageType).toBe(page);
  expect(probe.detectPageType(document, base + path)).toBe(gate);
});
it('keeps unknown and sign-in routes inert and continuity opt-in for existing settings', () => {
  expect(normalizeFeatures({ video: true }).continuity).toBe(false);
  for (const site of SITE_DEFINITIONS) {
    expect(planFor(site, 'login').features).toEqual([]);
    expect(planFor(site, 'unknown').regions).toEqual([]);
    expect(planFor(site, 'live').features).not.toContain('continuity');
    expect(planFor(site, 'detail').maturity).toBe(site.status);
  }
  for (const id of ['tiktok', 'youtube', 'zhihu', 'bilibili', 'douyin'] as const)
    expect(planFor(requireSiteById(id), 'detail').features).toContain('continuity');
});
