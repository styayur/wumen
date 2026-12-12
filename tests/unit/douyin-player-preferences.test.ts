import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDouyinPlayerPreferences } from '@/adapters/douyin/player-preferences';
import type { EnhancementEnvironment, SiteEnhancement } from '@/core/enhancement';
import { ObserverHub } from '@/core/observation';
import { resolvePageContext } from '@/core/page-context';
import { ResourceRegistry, ResourceScope, TaskScheduler } from '@/core/runtime';
import { allFeatures } from '../helpers';

const URL = 'https://www.douyin.com/jingxuan?modal_id=7710845137894608147';

interface ClickCounter {
  total: number;
}

function bindToggle(id: string, counter: ClickCounter): void {
  const button = document.getElementById(id);
  button?.addEventListener('click', () => {
    counter.total += 1;
    button.setAttribute(
      'aria-checked',
      button.getAttribute('aria-checked') === 'true' ? 'false' : 'true',
    );
  });
}

function setup(
  url = URL,
  features = allFeatures(),
  counters: { immersive: ClickCounter; danmaku: ClickCounter } = {
    immersive: { total: 0 },
    danmaku: { total: 0 },
  },
): SiteEnhancement {
  bindToggle('immersive', counters.immersive);
  bindToggle('danmaku', counters.danmaku);
  const enhancement = createDouyinPlayerPreferences({ document, getUrl: () => url }, features);
  enhancement.start();
  return enhancement;
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve(); // ObserverHub batches MutationObserver records in a microtask.
  vi.advanceTimersByTime(300);
}

describe('douyin player preferences', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.head.innerHTML = '';
    document.body.innerHTML = `
      <header><button id="login">登录</button></header>
      <div class="xgplayer-immersive-switch-setting">
        <button class="xg-switch" id="immersive" aria-checked="false"></button>
      </div>
      <div class="danmaku-switch">
        <button role="switch" id="danmaku" aria-checked="true"></button>
      </div>
      <div class="danmakuInputContainer" id="input"></div>
    `;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads native state first and applies clear-screen on and danmaku off', () => {
    const counters = { immersive: { total: 0 }, danmaku: { total: 0 } };
    const enhancement = setup(URL, allFeatures(), counters);

    expect(counters.immersive.total).toBe(1);
    expect(counters.danmaku.total).toBe(1);
    expect(document.getElementById('immersive')?.getAttribute('aria-checked')).toBe('true');
    expect(document.getElementById('danmaku')?.getAttribute('aria-checked')).toBe('false');

    enhancement.dispose();
  });

  it('does not click again when the state already matches', async () => {
    document.getElementById('immersive')?.setAttribute('aria-checked', 'true');
    document.getElementById('danmaku')?.setAttribute('aria-checked', 'false');
    const counters = { immersive: { total: 0 }, danmaku: { total: 0 } };
    const enhancement = setup(URL, allFeatures(), counters);

    expect(counters.immersive.total).toBe(0);
    expect(counters.danmaku.total).toBe(0);

    document.body.appendChild(document.createElement('div'));
    await flush();
    expect(counters.immersive.total).toBe(0);
    expect(counters.danmaku.total).toBe(0);
    enhancement.dispose();
  });

  it('never fights a user change on the danmaku switch', async () => {
    const counters = { immersive: { total: 0 }, danmaku: { total: 0 } };
    const enhancement = setup(URL, allFeatures(), counters);
    expect(counters.danmaku.total).toBe(1);

    vi.advanceTimersByTime(1000);
    document.getElementById('danmaku')?.click();
    expect(counters.danmaku.total).toBe(2);
    await flush();
    await flush();

    expect(counters.danmaku.total).toBe(2);
    expect(document.getElementById('danmaku')?.getAttribute('aria-checked')).toBe('true');
    enhancement.dispose();
  });

  it('hides the danmaku input when the header shows a logged-out state', () => {
    const enhancement = setup();

    const input = document.getElementById('input');
    expect(input?.hasAttribute('data-wumen-player-hidden')).toBe(true);
    expect(document.querySelector('[data-wumen-player-style="douyin"]')).not.toBeNull();

    enhancement.dispose();
    expect(document.querySelector('[data-wumen-player-hidden]')).toBeNull();
    expect(document.querySelector('[data-wumen-player-style]')).toBeNull();
  });

  it('keeps the danmaku input when the page is logged in', () => {
    document.getElementById('login')?.remove();
    const enhancement = setup();

    expect(document.getElementById('input')?.hasAttribute('data-wumen-player-hidden')).toBe(false);
    enhancement.dispose();
  });

  it('does nothing on live pages or when the feature is off', () => {
    const counters = { immersive: { total: 0 }, danmaku: { total: 0 } };
    const live = setup('https://www.douyin.com/live/123', allFeatures(), counters);
    expect(counters.immersive.total).toBe(0);
    expect(counters.danmaku.total).toBe(0);
    expect(document.getElementById('input')?.hasAttribute('data-wumen-player-hidden')).toBe(false);
    live.dispose();

    const off = setup(URL, allFeatures({ player: false }), counters);
    expect(counters.immersive.total).toBe(0);
    expect(counters.danmaku.total).toBe(0);
    off.dispose();
  });

  it('increments only affected controls and never retries an ineffective native click', async () => {
    const enhancement = setup();
    const scans = vi.spyOn(document, 'querySelectorAll');
    const control = document.createElement('button');
    control.dataset.e2e = 'danmaku-switch';
    const click = vi.fn();
    control.addEventListener('click', click);
    document.body.append(control);
    await flush();
    expect(click).not.toHaveBeenCalled();

    control.dataset.state = 'on';
    await flush();
    expect(click).toHaveBeenCalledTimes(1);
    control.dataset.state = 'off';
    await flush();
    control.dataset.state = 'on';
    await flush();
    document.body.append(document.createElement('div'));
    await flush();
    expect(click).toHaveBeenCalledTimes(1);
    expect(scans).not.toHaveBeenCalled();
    scans.mockRestore();
    enhancement.dispose();
  });

  it('restores the input on login text changes and clears owned markers on detachment', async () => {
    const enhancement = setup();
    const marker = 'data-wumen-player-hidden';
    const input = document.getElementById('input')!;
    const text = document.getElementById('login')!.firstChild as Text;
    expect(input.hasAttribute(marker)).toBe(true);
    text.data = '我的账号';
    await flush();
    expect(input.hasAttribute(marker)).toBe(false);
    text.data = '登录';
    await flush();
    expect(input.hasAttribute(marker)).toBe(true);
    input.remove();
    await flush();
    expect(input.hasAttribute(marker)).toBe(false);
    expect(document.querySelector('[data-wumen-player-style]')).toBeNull();
    enhancement.dispose();
  });

  it('obeys the runtime gate, skips disabled controls and preserves attempt identity across remounts', async () => {
    const registry = new ResourceRegistry();
    const scope = new ResourceScope(registry);
    const context = resolvePageContext(document, 'douyin', URL, 1);
    let allowed = false;
    const env: EnhancementEnvironment = {
      document,
      getUrl: () => URL,
      runtime: {
        hub: ObserverHub.forDocument(document),
        scope,
        scheduler: new TaskScheduler(),
        session: new Map(),
        getContext: () => context,
        allows: () => allowed,
      },
    };
    const button = document.querySelector<HTMLButtonElement>('#danmaku')!;
    button.disabled = true;
    const click = vi.fn();
    button.addEventListener('click', click);
    const first = createDouyinPlayerPreferences(env, allFeatures());
    first.start();
    expect(document.querySelector('[data-wumen-player-hidden]')).toBeNull();
    expect(click).not.toHaveBeenCalled();

    allowed = true;
    document.body.append(document.createElement('div'));
    await flush();
    expect(click).not.toHaveBeenCalled();
    button.disabled = false;
    await flush();
    expect(click).toHaveBeenCalledTimes(1);

    first.dispose();
    createDouyinPlayerPreferences(env, allFeatures()).start();
    expect(click).toHaveBeenCalledTimes(1);
    scope.dispose();
    expect(document.querySelector('[data-wumen-player-hidden]')).toBeNull();
    expect(registry.snapshot()).toMatchObject({
      observer: 0,
      subscription: 0,
      listener: 0,
      task: 0,
    });
  });
});

describe('Douyin native player evidence', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });
  it('uses only the current feed player and follows activation without rebuilding controls', async () => {
    document.body.innerHTML = ['feed-active-video', 'feed-video', 'feed-live']
      .map(
        (scope, i) =>
          `<div data-e2e="${scope}"><div class="xgplayer"><div class="xgplayer-immersive-switch-setting"><button class="xg-switch" id="toggle${i}" aria-checked="false"></button></div></div></div>`,
      )
      .join('');
    const counters = [{ total: 0 }, { total: 0 }, { total: 0 }];
    counters.forEach((c, i) => bindToggle('toggle' + i, c));
    const layer = setup();
    try {
      expect(counters.map((c) => c.total)).toEqual([1, 0, 0]);
      document.body.children[0]!.setAttribute('data-e2e', 'feed-video');
      document.body.children[1]!.setAttribute('data-e2e', 'feed-active-video');
      await flush();
      expect(counters.map((c) => c.total)).toEqual([1, 1, 0]);
    } finally {
      layer.dispose();
    }
  });
  it('does not report an ineffective click as a confirmed preference', () => {
    document.body.innerHTML = '<button data-e2e="danmaku-switch" aria-pressed="true"></button>';
    const click = vi.fn();
    document.querySelector('button')!.addEventListener('click', click);
    const layer = setup();
    try {
      expect(click).toHaveBeenCalledTimes(1);
      expect(layer.getDiagnostics?.()).toMatchObject({
        immersive: 'missing',
        danmaku: 'unconfirmed',
      });
    } finally {
      layer.dispose();
    }
  });
  it('restores only an observed native state on disable, leaving later site changes alone', () => {
    document.body.innerHTML =
      '<div class="xgplayer-immersive-switch-setting"><button id="immersive" class="xg-switch" aria-checked="false"></button></div><button data-e2e="danmaku-switch" id="danmaku" aria-checked="true"></button>';
    const counters = { immersive: { total: 0 }, danmaku: { total: 0 } };
    const layer = setup(URL, allFeatures(), counters);
    document.getElementById('danmaku')!.setAttribute('aria-checked', 'true');
    layer.dispose();
    expect(counters).toEqual({ immersive: { total: 2 }, danmaku: { total: 1 } });
    expect(document.getElementById('immersive')!.getAttribute('aria-checked')).toBe('false');
  });
});
