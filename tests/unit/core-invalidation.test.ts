import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { BaseAdapter } from '@/core/adapter-manager';
import { ObserverHub, type MutationBatch } from '@/core/observation';
import { ResourceRegistry, ResourceScope, TaskScheduler } from '@/core/runtime';
import { GATE_PROFILES } from '@/adapters/gates';
import { requireSiteById } from '@/shared/sites';
import type { EnhancementEnvironment } from '@/core/enhancement';
import { allFeatures } from '../helpers';

let adapter: BaseAdapter;
let env: NonNullable<EnhancementEnvironment['runtime']>;
const scopeList: ResourceScope[] = [];
const flush = () => vi.advanceTimersByTimeAsync(150);
const refresh = vi.fn();
const url = 'https://www.douyin.com/jingxuan?modal_id=7715442131309693178';

beforeEach(() => {
  vi.useFakeTimers();
  document.body.replaceChildren();
  refresh.mockClear();
  adapter = new BaseAdapter(
    requireSiteById('douyin'),
    [],
    { document, features: allFeatures(), getUrl: () => url },
    GATE_PROFILES.douyin,
    (e) => {
      env = e.runtime!;
      return { start() {}, dispose() {}, refresh };
    },
  );
});

afterEach(() => {
  adapter.dispose();
  for (const scope of scopeList.splice(0)) scope.dispose();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('discovers late ordinary div roots, video mounts, lost attributes and replacements', async () => {
  await adapter.initialize();
  expect(env.getContext().state).toBe('pending');
  document.body.innerHTML = '<div id="app"><div class="xgplayer"></div></div>';
  await flush();
  const player = document.querySelector('.xgplayer')!;
  expect(env.getContext().player).toBe(player);
  player.append(document.createElement('video'));
  await flush();
  expect(env.getContext().capabilities).toContain('player');
  player.firstChild!.remove();
  await flush();
  expect(env.getContext().capabilities).not.toContain('player');
  player.removeAttribute('class');
  await flush();
  expect(env.getContext().player).toBeNull();
  player.setAttribute('data-e2e', 'feed-active-video');
  await flush();
  expect(env.getContext().player).toBe(player);
  document.body.innerHTML = '<div><div id="sliderVideo"><video></video></div></div>';
  await flush();
  expect(env.getContext().player).toBe(document.querySelector('#sliderVideo'));
});

it('keeps only the current route generation, including a replaced feed', async () => {
  await adapter.initialize();
  document.body.innerHTML = '<div class="xgplayer"></div>';
  await vi.advanceTimersByTimeAsync(5);
  adapter.changeRoute('https://www.douyin.com/live/2');
  adapter.changeRoute('https://www.douyin.com/jingxuan');
  document.body.innerHTML = '<div><div data-e2e="feed-list"></div></div>';
  await flush();
  expect(env.getContext().generation).toBe(3);
  expect(env.getContext().feed).toBe(document.querySelector('[data-e2e]'));
  expect(adapter.getDiagnostics().applyCount).toBe(4);
  document.body.innerHTML = '<div><div id="sliderVideo"></div></div>';
  await flush();
  expect(env.getContext().feed).toBe(document.querySelector('#sliderVideo'));
});

it('does not probe a whole document on irrelevant mutation or repeat immediately after a batch', async () => {
  const inspect = vi.spyOn(GATE_PROFILES.douyin.contentProbe, 'inspect');
  await adapter.initialize();
  await vi.advanceTimersByTimeAsync(1000);
  inspect.mockClear();
  document.body.append(document.createElement('aside'));
  await vi.advanceTimersByTimeAsync(800);
  expect(inspect).not.toHaveBeenCalled();
  document.body.innerHTML = '<div class="xgplayer"><video></video></div>';
  await vi.advanceTimersByTimeAsync(800);
  expect(inspect).toHaveBeenCalledTimes(1);
  expect(adapter.getDiagnostics().corePerformance?.gatePerformance?.probeQueries).toBeGreaterThan(
    0,
  );
});

it('retains gate evidence on unrelated changes and detects characterData plus removed attributes', async () => {
  document.body.innerHTML = '<div class="captcha-widget">Wait</div>';
  await adapter.initialize();
  await vi.advanceTimersByTimeAsync(1000);
  const widget = document.querySelector('.captcha-widget')!;
  (widget.firstChild as Text).data = '安全验证';
  await flush();
  expect(
    adapter.getDiagnostics().gate?.evidence.some((x) => x.value === 'text:captcha-label'),
  ).toBe(true);
  document.body.append(document.createElement('aside'));
  await flush();
  expect(env.allows('player')).toBe(false);
  widget.removeAttribute('class');
  await vi.advanceTimersByTimeAsync(850);
  expect(env.allows('player')).toBe(true);
  expect(refresh).toHaveBeenCalled();
  expect(document.querySelector('[data-wumen-restricted]')).toBeNull();
});

it('blocks native player interaction while new evidence awaits evaluation', async () => {
  await adapter.initialize();
  document.body.innerHTML =
    '<div id="captcha_container"></div><div class="xgplayer"><video></video></div>';
  await vi.advanceTimersByTimeAsync(1);
  expect(env.allows('player')).toBe(false);
  await flush();
  expect(env.allows('player')).toBe(false);
  document.querySelector('#captcha_container')!.remove();
  await flush();
  expect(env.allows('player')).toBe(true);
});

it('preserves synchronous and asynchronous site effects inside an owned write', async () => {
  const hub = ObserverHub.forDocument(document);
  const scope = new ResourceScope(new ResourceRegistry());
  scopeList.push(scope);
  const batches: MutationBatch[] = [];
  const btn = document.body.appendChild(document.createElement('button'));
  btn.onclick = () => {
    btn.className = 'changed';
    document.body.append(document.createElement('article'));
    queueMicrotask(() => document.body.append(document.createElement('aside')));
  };
  hub.subscribe(scope, (batch) => batches.push(batch), {
    attributes: ['class', 'data-wumen-demo'],
  });
  hub.write(() => {
    btn.setAttribute('data-wumen-demo', 'owned');
    btn.click();
  });
  await flush();
  expect(batches.flatMap((b) => b.added.map((el) => el.localName))).toEqual(['article', 'aside']);
  expect(batches.flatMap((b) => [...(b.attributes.get(btn) ?? [])])).toEqual(['class']);
});

it('counts a physical observer separately from multiple registries and deduplicates across callbacks', async () => {
  const doc = document.implementation.createHTMLDocument();
  const hub = ObserverHub.forDocument(doc);
  for (let i = 0; i < 2; i++) {
    const scope = new ResourceScope(new ResourceRegistry());
    scopeList.push(scope);
    hub.subscribe(scope, () => {}, { attributes: ['class'] });
  }
  doc.body.className = 'one';
  await flush();
  doc.body.className = 'two';
  await flush();
  expect(hub.snapshot()).toMatchObject({
    actualObservers: 1,
    subscriptions: 2,
    uniqueNodes: 1,
    nodeSignals: 2,
  });
  for (const scope of scopeList) scope.dispose();
  expect(hub.snapshot()).toMatchObject({ actualObservers: 0, subscriptions: 0 });
});

it('advances a pending deadline and releases frame resources on cancellation', async () => {
  const scope = new ResourceScope(new ResourceRegistry());
  scopeList.push(scope);
  const scheduler = new TaskScheduler();
  const stale = vi.fn();
  const latest = vi.fn();
  scheduler.schedule(scope, 'key', stale, 400);
  scheduler.schedule(scope, 'key', latest, 10);
  await vi.advanceTimersByTimeAsync(20);
  expect(latest).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(410);
  expect(stale).not.toHaveBeenCalled();
  scheduler.schedule(scope, 'frame', stale, 0, window);
  expect(scope.registry.snapshot()).toMatchObject({ raf: 1, task: 1 });
  scope.dispose();
  await flush();
  expect(stale).not.toHaveBeenCalled();
  expect(scope.registry.snapshot()).toMatchObject({ raf: 0, timer: 0, task: 0 });
});

it('ignores decorative and live media and prefers the active Douyin modal over preloads', async () => {
  document.body.innerHTML =
    '<main><header><video></video></header><div class="header-ui"><video></video></div><div data-e2e="live-player"><video></video></div></main>';
  await adapter.initialize();
  expect(env.getContext().player).toBeNull();
  expect(adapter.getDiagnostics().gate).toMatchObject({ pageType: 'video', content: 'empty' });
  document.body.insertAdjacentHTML(
    'beforeend',
    '<div id="sliderVideo"><div class="xgplayer"><video></video></div><div data-e2e="feed-active-video"><video></video></div></div>',
  );
  await flush();
  expect(env.getContext().player).toBe(document.querySelector('[data-e2e="feed-active-video"]'));
  expect(env.getContext().capabilities).toContain('player');
});

it('leaves a native full login panel open until the page or user dismisses it', async () => {
  document.body.innerHTML =
    '<div id="login-full-panel-test"><div id="login-panel"><button class="login-panel-close">close</button></div></div>';
  const close = vi.fn();
  document.querySelector('button')!.addEventListener('click', close);
  await adapter.initialize();
  await vi.advanceTimersByTimeAsync(1200);
  expect(close).not.toHaveBeenCalled();
  expect(adapter.getDiagnostics().gate).toMatchObject({
    gateType: 'auth-required',
    restrictedViewShown: false,
    policyReason: 'native-blocking-login',
  });
  expect(env.protects?.(document.querySelector('button')!)).toBe(true);
  expect(env.allows('player')).toBe(false);
  document.body.insertAdjacentHTML('beforeend', '<div class="xgplayer"><video></video></div>');
  await flush();
  expect(env.allows('player')).toBe(false);
  const panel = document.querySelector('#login-full-panel-test')!;
  const wrapper = document.createElement('div');
  wrapper.className = 'disturb-login-panel';
  wrapper.innerHTML = '登录 <span>×</span>';
  panel.append(wrapper);
  wrapper.querySelector('span')!.click();
  panel.replaceChildren();
  await flush();
  expect(env.allows('player')).toBe(true);
  expect(refresh).toHaveBeenCalled();
});

it('releases a soft login when a challenge mounts inside it', async () => {
  document.body.innerHTML = '<div id="login-panel"></div>';
  await adapter.initialize();
  const login = document.querySelector('#login-panel')!;
  expect(login.hasAttribute('data-wumen-gate-login')).toBe(true);
  login.innerHTML = '<div id="captcha_container">安全验证</div>';
  await flush();
  expect(adapter.getDiagnostics().gate?.gateType).toBe('captcha');
  expect(login.hasAttribute('data-wumen-gate-login')).toBe(false);
  expect(env.allows('player')).toBe(false);
});

it('restores scroll classes on their exact original elements', async () => {
  adapter.dispose();
  adapter = new BaseAdapter(
    requireSiteById('rednote'),
    [],
    { document, features: allFeatures(), getUrl: () => 'https://www.rednote.com/zh' },
    GATE_PROFILES.rednote,
  );
  document.body.classList.add('reds-lock-scroll');
  document.body.innerHTML = '<div class="xhs-login-modal">登录</div>';
  try {
    await adapter.initialize();
    expect(document.body.classList.contains('reds-lock-scroll')).toBe(false);
    adapter.dispose();
    expect(document.body.classList.contains('reds-lock-scroll')).toBe(true);
    expect(document.documentElement.classList.contains('reds-lock-scroll')).toBe(false);
  } finally {
    document.body.classList.remove('reds-lock-scroll');
    document.documentElement.classList.remove('reds-lock-scroll');
  }
});

it('distinguishes a security interstitial from an unenhanced empty page without injecting UI', async () => {
  document.body.textContent = '验证码中间页';
  await adapter.initialize();
  expect(adapter.getDiagnostics()).toMatchObject({
    status: 'restricted',
    statusReason: 'page:restricted',
  });
  expect(document.querySelector('[data-wumen-restricted]')).toBeNull();
});

it('releases a recycled login surface and does not click a close button around real content', async () => {
  document.body.innerHTML = '<div id="login-panel"></div>';
  await adapter.initialize();
  const panel = document.querySelector('#login-panel')!;
  expect(panel.hasAttribute('data-wumen-gate-login')).toBe(true);
  panel.innerHTML = '<video></video><button class="login-panel-close">close</button>';
  const close = vi.fn();
  panel.querySelector('button')!.addEventListener('click', close);
  await flush();
  expect(panel.hasAttribute('data-wumen-gate-login')).toBe(false);
  expect(close).not.toHaveBeenCalled();
});

it('deduplicates the same note across overlapping card probe selectors', () => {
  const url = 'https://www.rednote.com/zh';
  const probe = GATE_PROFILES.rednote.contentProbe;
  document.body.innerHTML =
    '<div class="feeds-page"><div class="note-item">fresh public note</div></div>';
  expect(probe.inspect(document, url, probe.detectPageType(document, url)).availability).toBe(
    'partial',
  );
});

it.each([
  ['zhihu', 'https://www.zhihu.com/search?q=fixture', 'SearchResult-Card'],
  ['bilibili', 'https://search.bilibili.com/all?keyword=fixture', 'bili-video-card'],
  ['rednote', 'https://www.rednote.com/zh/search_result', 'note-item'],
  ['xiaohongshu', 'https://www.xiaohongshu.com/search_result', 'note-item'],
  ['weibo', 'https://s.weibo.com/weibo', 'card-wrap'],
  ['douyin', 'https://www.douyin.com/search/fixture', 'video'],
] as const)('probes public search results on %s', (site, url, name) => {
  const probe = GATE_PROFILES[site].contentProbe;
  document.body.innerHTML = (
    '<article data-e2e="search-card-video" class="' +
    name +
    '">A visible public result with text</article>'
  ).repeat(3);
  expect(probe.inspect(document, url, probe.detectPageType(document, url)).availability).toBe(
    'ready',
  );
});

it('recognizes an active modal even inside a broad header-ui layout, excluding live embeds', async () => {
  document.body.innerHTML =
    '<div class="header-ui"><video></video><div data-e2e="feed-live"><div data-e2e="feed-active-video"><video></video></div></div><div id="modal" data-e2e="feed-active-video"><video></video></div></div>';
  await adapter.initialize();
  expect(env.getContext().player).toBe(document.querySelector('#modal'));
  expect(env.getContext().capabilities).toContain('player');
  expect(adapter.getDiagnostics().gate?.content).toBe('partial');
});
