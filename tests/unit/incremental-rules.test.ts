import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAdapterForSite, getRulesForSite } from '@/adapters';
import { createBilibiliFeedFilter } from '@/adapters/bilibili/feed-filter';
import type { MutationBatch } from '@/core/observation';
import { RuleEngine } from '@/core/rule-engine';
import { adaptLegacyRule, validateRuleSpec, toLegacyRule } from '@/core/rule-spec';
import type { SiteId } from '@/shared/types';
import { allFeatures, makeRule } from '../helpers';

const hidden = 'data-wumen-hidden';
const empty: MutationBatch = {
  added: [],
  removed: [],
  parents: [],
  text: [],
  attributes: new Map(),
};
function attributes(element: Element, name = 'class'): MutationBatch {
  return { ...empty, attributes: new Map([[element, new Set([name])]]) };
}
const cleanups: (() => void)[] = [];
function run(site: SiteId, markup: string, login = false) {
  document.body.innerHTML = markup;
  const engine = new RuleEngine({
    document,
    rules: getRulesForSite(site),
    features: allFeatures({ 'login-wall': login }),
  });
  cleanups.push(() => engine.restore());
  engine.apply();
  return engine;
}
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('incremental RuleSpec execution', () => {
  it('finishes a bounded overflow in scheduled batches and notices attribute-only changes', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div adid="1"></div>'.repeat(63) + '<aside></aside>';
    const adapter = createAdapterForSite('weibo', {
      document,
      getUrl: () => 'https://weibo.com/',
      features: allFeatures({ 'login-wall': false }),
    })!;
    cleanups.push(() => adapter.dispose());
    await adapter.initialize();
    expect(document.querySelectorAll('[data-wumen-hidden]')).toHaveLength(30);
    const aside = document.querySelector('aside')!;
    aside.setAttribute('action-type', 'feed_list_ad');
    await vi.advanceTimersByTimeAsync(500);
    expect(document.querySelectorAll('[data-wumen-hidden]')).toHaveLength(64);
    expect(
      adapter.getDiagnostics().corePerformance?.ruleExecution?.incrementalRuns,
    ).toBeGreaterThanOrEqual(2);
    aside.removeAttribute('action-type');
    await vi.advanceTimersByTimeAsync(250);
    expect(aside.hasAttribute(hidden)).toBe(false);
    adapter.dispose();
    expect(document.querySelectorAll('[data-wumen-hidden]')).toHaveLength(0);
  });

  it('observes direct text changes and rechecks only affected ancestors', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div class="sponsored"><span>普通</span></div>';
    const adapter = createAdapterForSite('rednote', {
      document,
      getUrl: () => 'https://www.rednote.com/zh/explore',
      features: allFeatures(),
    })!;
    cleanups.push(() => adapter.dispose());
    await adapter.initialize();
    const card = document.querySelector('div')!;
    const text = document.querySelector('span')!.firstChild as Text;
    text.data = '推广';
    await vi.advanceTimersByTimeAsync(200);
    expect(card.hasAttribute(hidden)).toBe(true);
    text.data = '普通';
    await vi.advanceTimersByTimeAsync(200);
    expect(card.hasAttribute(hidden)).toBe(false);
  });

  it('reports actual global and partial queries, fallback reasons, and per-route node counts', () => {
    const engine = run('bilibili', '', true);
    const before = engine.getExecutionMetrics().ruleExecution;
    const card = document.createElement('div');
    card.className = 'ad-report';
    document.body.append(card);
    engine.apply({ ...empty, added: [card] });
    engine.apply(attributes(card));
    const { legacyFallbackRuns, ruleExecution: result } = engine.getExecutionMetrics();
    expect(legacyFallbackRuns).toBe(2);
    expect(result).toMatchObject({
      initialRuns: 1,
      incrementalRuns: 2,
      incrementalNodes: 2,
      uniqueIncrementalNodes: 1,
      fullPageScans: before.fullPageScans + 4,
    });
    expect(result.fallbacks).toEqual([
      { reason: 'login-or-scroll', runs: 2, durationMs: expect.any(Number) },
      { reason: 'context-evidence', runs: 2, durationMs: expect.any(Number) },
    ]);
    expect(engine.getPerformance().selectorScans).toBe(
      result.fullPageScans + result.subtreeQueries,
    );
    expect(engine.getRuleStats()).toHaveLength(1);
    card.setAttribute(hidden, 'site');
    expect(engine.getRuleStats()).toEqual([]);
  });

  it('releases stale lower priority ownership before a recycled card switches rules', () => {
    const engine = run('bilibili', '<div class="ad-report"></div>');
    const card = document.querySelector('div')!;
    card.className = 'bili-app-download';
    engine.apply(attributes(card));
    expect(card.getAttribute(hidden)).toContain('bilibili-app-download');
  });

  it('keeps the signed-out nav login and hides the separate guide and download entry only', () => {
    const engine = run(
      'bilibili',
      '<div class="header-avatar-unlogin-wrap"><span>登录</span></div>' +
        '<div class="login-tip"><div class="login-btn">立即登录</div></div>' +
        '<a class="left-entry__item-trigger" href="//app.bilibili.com/">下载客户端</a>' +
        '<a class="left-entry__item-trigger" href="//live.bilibili.com">直播</a>',
      true,
    );
    expect(document.querySelector('.header-avatar-unlogin-wrap')!.hasAttribute(hidden)).toBe(false);
    expect(document.querySelector('.login-tip')!.hasAttribute(hidden)).toBe(true);
    expect(document.querySelector('a[href="//app.bilibili.com/"]')!.hasAttribute(hidden)).toBe(
      true,
    );
    expect(document.querySelector('a[href="//live.bilibili.com"]')!.hasAttribute(hidden)).toBe(
      false,
    );
    expect(engine.getRuleStats().map((stat) => stat.ruleId)).toEqual(
      expect.arrayContaining(['bilibili-nav-login-promo', 'bilibili-app-download']),
    );
  });

  it('stands the detached promo down while the user is actively opening login', () => {
    const engine = run(
      'bilibili',
      '<div class="header-avatar-unlogin-wrap"><span>登录</span></div><button>立即登录</button>' +
        '<div class="login-tip">立即登录</div>',
      true,
    );
    const wrap = document.querySelector('.header-avatar-unlogin-wrap')!;
    const guide = document.querySelector('.login-tip')!;
    expect(wrap.hasAttribute(hidden)).toBe(false);
    expect(guide.hasAttribute(hidden)).toBe(true);
    document.querySelector('button')!.click();
    engine.apply();
    expect(guide.hasAttribute(hidden)).toBe(false);
    expect(wrap.hasAttribute(hidden)).toBe(false);
  });

  it('releases the login guide when the alternate entry disappears and protects nested variants', () => {
    const engine = run(
      'bilibili',
      '<div class="header-avatar-unlogin-wrap"><span class="login-tip">登录</span></div>' +
        '<div id="guide" class="login-tip">立即登录</div>' +
        '<div class="login-tip">立即登录<input type="password"></div>',
      true,
    );
    const guide = document.querySelector('#guide')!;
    expect([...document.querySelectorAll('[data-wumen-hidden]')]).toEqual([guide]);
    document.querySelector('.header-avatar-unlogin-wrap')!.remove();
    engine.apply();
    expect(guide.hasAttribute(hidden)).toBe(false);
  });

  it('never changes document scrolling for a header hover card, including after class reuse', () => {
    const engine = run(
      'bilibili',
      '<div class="bili-header"><div class="login-panel-popover">登录后你可以查看更多</div></div>',
      true,
    );
    const popover = document.querySelector('.login-panel-popover')!;
    expect(popover.hasAttribute(hidden)).toBe(false);
    expect(document.querySelector('[data-wumen-scroll]')).toBeNull();
    popover.className = 'login-panel';
    engine.apply(attributes(popover));
    expect(popover.hasAttribute(hidden)).toBe(false);
    expect(document.querySelector('[data-wumen-scroll]')).toBeNull();
  });

  it('keeps the real auth panel intact once the user opens login', () => {
    const engine = run(
      'bilibili',
      '<div class="bili-mini-login">扫码登录</div><button>登录/注册</button>',
      true,
    );
    const panel = document.querySelector('.bili-mini-login')!;
    expect(panel.hasAttribute(hidden)).toBe(true);
    document.querySelector('button')!.click();
    engine.apply();
    expect(panel.hasAttribute(hidden)).toBe(false);
  });

  it('restores protected cards on a Gate transition even without card mutations', () => {
    let blocked = false;
    document.body.innerHTML = '<div class="ad-report"></div>';
    const engine = new RuleEngine({
      document,
      features: allFeatures(),
      specs: getRulesForSite('bilibili').map((rule) => adaptLegacyRule(rule)),
      protects: () => blocked,
    });
    cleanups.push(() => engine.restore());
    engine.apply();
    const card = document.querySelector('div')!;
    expect(card.hasAttribute(hidden)).toBe(true);
    blocked = true;
    engine.apply(empty, true);
    expect(card.hasAttribute(hidden)).toBe(false);
    blocked = false;
    engine.apply(empty, true);
    expect(card.hasAttribute(hidden)).toBe(true);
    expect(
      engine
        .getExecutionMetrics()
        .ruleExecution.fallbacks.some((item) => item.reason === 'gate-transition'),
    ).toBe(true);
  });

  it('validates and round-trips typed destination guards', () => {
    const rule = getRulesForSite('bilibili').find((r) => r.id === 'bilibili-feed-ad-links')!;
    const spec = adaptLegacyRule(rule);
    expect(toLegacyRule(spec)).toEqual(rule);
    expect(() => validateRuleSpec({ ...spec, guard: { destination: 'anything' } })).toThrow(
      'destination',
    );
    expect(() => validateRuleSpec({ ...spec, siteId: 'zhihu' })).toThrow('destination');
  });

  it('does not rescan the document or revalidate unrelated cards when adding an ad', () => {
    const engine = run('bilibili', '<section><div class="ad-report"></div></section>');
    const existing = document.querySelector('.ad-report')!;
    const newRoot = document.createElement('div');
    newRoot.innerHTML = '<div class="ad-report"></div>';
    document.body.append(newRoot);
    const scan = vi.spyOn(document, 'querySelectorAll');
    const untouched = vi.spyOn(existing, 'matches');
    engine.apply({ ...empty, added: [newRoot], parents: [document.body] });
    expect(newRoot.firstElementChild?.hasAttribute(hidden)).toBe(true);
    expect(scan).not.toHaveBeenCalled();
    expect(untouched).not.toHaveBeenCalled();
  });

  it('retains an unlock while the original overlay remains and releases it when evidence is removed', () => {
    const engine = run('zhihu', '<aside class="signFlowModal">登录</aside>', true);
    expect(document.documentElement.hasAttribute('data-wumen-scroll')).toBe(true);
    const item = document.createElement('div');
    document.body.append(item);
    engine.apply({ ...empty, added: [item] });
    expect(document.documentElement.hasAttribute('data-wumen-scroll')).toBe(true);
    const login = document.querySelector('aside')!;
    login.remove();
    engine.apply({ ...empty, removed: [login], parents: [document.body] });
    expect(document.documentElement.hasAttribute('data-wumen-scroll')).toBe(false);
    expect(login.hasAttribute(hidden)).toBe(false);
  });

  it('restores a mask if requireAny disappears, even if its own class still contains login', () => {
    const engine = run(
      'rednote',
      '<aside class="login-modal">登录</aside><div class="login-mask"></div>',
      true,
    );
    const mask = document.querySelector('.login-mask')!;
    expect(mask.hasAttribute(hidden)).toBe(true);
    const modal = document.querySelector('aside')!;
    modal.remove();
    engine.apply({ ...empty, removed: [modal], parents: [document.body] });
    expect(mask.hasAttribute(hidden)).toBe(false);
  });

  it('returns a detached node to the site on immediate teardown before the next apply', () => {
    const engine = run('weibo', '<div adid="1"></div>');
    const ad = document.querySelector('div')!;
    expect(ad.hasAttribute(hidden)).toBe(true);
    ad.remove();
    engine.restore();
    expect(ad.hasAttribute(hidden)).toBe(false);
  });

  it('filters actual text matches before applying a bounded sponsored batch', () => {
    document.body.innerHTML =
      '<div class="card">普通</div><div class="card">推广</div><div class="card">广告</div>';
    const engine = new RuleEngine({
      document,
      features: allFeatures(),
      rules: [
        makeRule({
          feature: 'ads',
          selector: '.card',
          action: 'filterSponsoredContent',
          textPatterns: ['推广', '广告'],
          guard: { maxMatches: 1 },
        }),
      ],
    });
    cleanups.push(() => engine.restore());
    expect(engine.apply().applied).toBe(1);
    expect(document.querySelectorAll('[' + hidden + ']')).toHaveLength(1);
    expect(engine.apply(empty).applied).toBe(1);
    expect(document.querySelectorAll('[' + hidden + ']')).toHaveLength(2);
  });

  it('rechecks protected ancestors on media insertion and removal', () => {
    const engine = run('weibo', '<div adid="1"><section></section></div>');
    const card = document.querySelector('div')!;
    const parent = document.querySelector('section')!;
    const video = document.createElement('video');
    parent.append(video);
    engine.apply({ ...empty, added: [video], parents: [parent] });
    expect(card.hasAttribute(hidden)).toBe(false);
    video.remove();
    engine.apply({ ...empty, removed: [video], parents: [parent] });
    expect(card.hasAttribute(hidden)).toBe(true);
  });

  it('tracks descendants on wrapper changes and revalidates moved nodes', () => {
    const engine = run('xiaohongshu', '<div><span class="desc">正文</span></div>');
    const wrapper = document.querySelector('div')!;
    const child = wrapper.firstElementChild!;
    wrapper.className = 'note-detail';
    engine.apply(attributes(wrapper));
    expect(child.hasAttribute('data-wumen-copy')).toBe(true);
    wrapper.className = '';
    engine.apply(attributes(wrapper));
    expect(child.hasAttribute('data-wumen-copy')).toBe(false);
    wrapper.className = 'note-detail';
    engine.apply(attributes(wrapper));
    document.body.append(child);
    engine.apply({ ...empty, added: [child], parents: [wrapper, document.body] });
    expect(child.hasAttribute('data-wumen-copy')).toBe(false);
  });
});

describe('test-only work counters (W-26 audit)', () => {
  it('reports raw DOM API work without instrumenting Element.prototype', async () => {
    vi.useFakeTimers();
    const engine = run('weibo', '<div adid="1"><section></section></div>');
    const initial = engine.getWorkCounters();
    expect(initial.selectorScans).toBeGreaterThan(0);
    expect(initial.candidateChecks).toBeGreaterThan(0);
    expect(initial.protectChecks).toBeGreaterThan(0);

    const card = document.createElement('div');
    card.setAttribute('adid', '2');
    document.body.append(card);
    engine.apply({ ...empty, added: [card], parents: [document.body] });
    const incremental = engine.getWorkCounters();
    expect(incremental.candidateChecks).toBeGreaterThan(initial.candidateChecks);
    expect(incremental.subtreeSnapshots).toBeGreaterThan(initial.subtreeSnapshots);
    expect(incremental.incrementalNodes).toBeGreaterThan(0);
    expect(incremental.uniqueIncrementalNodes).toBeGreaterThan(0);
    expect(Reflect.get(Object.prototype, 'matches')).toBeUndefined();
    expect(Reflect.get(Object.prototype, 'querySelectorAll')).toBeUndefined();
  });
});

describe('ad and player boundaries', () => {
  it('checks parsed destination hosts, including changed links, before hiding a Bilibili card', () => {
    const engine = run(
      'bilibili',
      '<div class="feed-card"><a href="/video/BV1?ref=cm.bilibili.com"></a></div><div class="operate-card" data-target-url="https://example.test/?next=doubleclick.net"></div>',
    );
    const card = document.querySelector('.feed-card')!;
    const anchor = card.querySelector('a')!;
    const tracked = document.querySelector('.operate-card')!;
    expect(card.hasAttribute(hidden)).toBe(false);
    expect(tracked.hasAttribute(hidden)).toBe(false);
    anchor.href = '//cm.bilibili.com/track';
    engine.apply(attributes(anchor, 'href'));
    expect(card.hasAttribute(hidden)).toBe(true);
    anchor.href = 'https://cm.bilibili.com.example.test/';
    engine.apply(attributes(anchor, 'href'));
    expect(card.hasAttribute(hidden)).toBe(false);
    tracked.setAttribute('data-target-url', 'https://cm.doubleclick.net/track');
    engine.apply(attributes(tracked, 'data-target-url'));
    expect(tracked.hasAttribute(hidden)).toBe(true);
  });

  it('leaves unrelated sidebar frames visible', () => {
    run(
      'douyin',
      '<div id="videoSideBar"><iframe title="评论"></iframe><iframe title="广告"></iframe></div>',
    );
    expect(document.querySelector('iframe[title="评论"]')?.hasAttribute(hidden)).toBe(false);
    expect(document.querySelector('iframe[title="广告"]')?.hasAttribute(hidden)).toBe(true);
  });

  it.each([
    ['zhihu', '<div data-ad><article class="RichText"></article></div>'],
    ['xiaohongshu', '<div class="download-app"><section class="note-content"></section></div>'],
    ['rednote', '<div class="download-app"><section class="note-content"></section></div>'],
  ] as const)('protects content inside reused %s promotion wrappers', (site, markup) => {
    run(site, markup);
    expect(document.body.firstElementChild?.hasAttribute(hidden)).toBe(false);
  });

  it('scopes declarative live CSS to owned cards', () => {
    document.body.innerHTML =
      '<div class="feed-card bili-live-card"></div><div id="site" data-wumen-live-hidden="live"></div>';
    const enhancement = createBilibiliFeedFilter(
      { document, getUrl: () => 'https://www.bilibili.com/' },
      allFeatures(),
    );
    cleanups.push(() => enhancement.dispose());
    enhancement.start();
    expect(getComputedStyle(document.querySelector('.feed-card')!).display).toBe('none');
    expect(enhancement.getRuleStats?.()).toEqual([
      { ruleId: 'bilibili-live-recommendations', matched: 1 },
    ]);
    const feed = document.querySelector('.feed-card')!;
    feed.append(document.createElement('video'));
    expect(getComputedStyle(feed).display).not.toBe('none');
    enhancement.refresh?.();
    expect(enhancement.getRuleStats?.()).toEqual([]);
    const site = document.querySelector('#site')!;
    expect(getComputedStyle(site).display).not.toBe('none');
    enhancement.dispose();
    expect(site.getAttribute('data-wumen-live-hidden')).toBe('live');
  });
});
