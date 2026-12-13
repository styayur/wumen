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

  it('scans only affected controls without re-querying the document', async () => {
    const enhancement = setup();
    const scans = vi.spyOn(document, 'querySelectorAll');
    const control = document.createElement('button');
    control.dataset.e2e = 'danmaku-switch';
    control.dataset.state = 'off';
    const click = vi.fn();
    control.addEventListener('click', click);
    document.body.append(control);
    await flush();
    expect(click).not.toHaveBeenCalled();

    document.body.append(document.createElement('div'));
    await flush();
    expect(click).not.toHaveBeenCalled();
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

  it('obeys the runtime gate, skips disabled controls and re-reads reused controls on remount', async () => {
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
    // DOM-control identity is per enhancement instance: a rebuilt adapter must
    // re-read the reused control instead of trusting the previous instance.
    expect(click).toHaveBeenCalledTimes(2);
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
      vi.advanceTimersByTime(5000);
      expect(click).toHaveBeenCalledTimes(3);
      expect(layer.getDiagnostics?.()).toMatchObject({
        immersive: 'missing',
        danmaku: 'unconfirmed',
      });
    } finally {
      layer.dispose();
    }
  });
  it('releases applied preferences when the gate blocks and reapplies after recovery', async () => {
    document.body.innerHTML =
      '<div class="xgplayer"><video src="a.mp4"></video><button data-e2e="danmaku-switch" aria-checked="true" id="danmaku"></button></div>';
    const registry = new ResourceRegistry();
    const scope = new ResourceScope(registry);
    const context = resolvePageContext(document, 'douyin', URL, 1);
    let allowed = true;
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
    let clicks = 0;
    button.addEventListener('click', () => {
      clicks += 1;
      button.setAttribute(
        'aria-checked',
        button.getAttribute('aria-checked') === 'true' ? 'false' : 'true',
      );
    });
    const layer = createDouyinPlayerPreferences(env, allFeatures());
    layer.start();
    expect(clicks).toBe(1);
    expect(button.getAttribute('aria-checked')).toBe('false');

    // The video surface moves without resetting the switch. Ownership must
    // survive the rescan so the gate can still restore the native state.
    document.querySelector('video')!.setAttribute('src', 'b.mp4');
    document.body.append(document.createElement('div'));
    await flush();
    expect(clicks).toBe(1);
    expect(layer.getDiagnostics?.()?.danmaku).toBe('applied');

    allowed = false;
    layer.refresh?.();
    document.body.append(document.createElement('div'));
    await flush();
    expect(clicks).toBe(2);
    expect(button.getAttribute('aria-checked')).toBe('true');
    expect(layer.getDiagnostics?.()?.danmaku).toBe('blocked');

    allowed = true;
    layer.refresh?.();
    document.body.append(document.createElement('div'));
    await flush();
    expect(clicks).toBe(3);
    expect(button.getAttribute('aria-checked')).toBe('false');
    expect(layer.getDiagnostics?.()?.danmaku).toBe('applied');

    layer.dispose();
    expect(clicks).toBe(4);
    expect(button.getAttribute('aria-checked')).toBe('true');
    scope.dispose();
  });
  it('retries an ignored first toggle and confirms the observed result', async () => {
    document.body.innerHTML = '<button data-e2e="danmaku-switch" aria-pressed="true"></button>';
    const button = document.querySelector('button')!;
    let clicks = 0;
    button.addEventListener('click', () => {
      clicks += 1;
      if (clicks >= 2) button.setAttribute('aria-pressed', 'false');
    });
    const layer = setup();
    try {
      expect(clicks).toBe(1);
      expect(layer.getDiagnostics?.()?.danmaku).toBe('unconfirmed');
      vi.advanceTimersByTime(600);
      expect(clicks).toBe(2);
      expect(layer.getDiagnostics?.()?.danmaku).toBe('applied');
      vi.advanceTimersByTime(5000);
      expect(clicks).toBe(2);
    } finally {
      layer.dispose();
    }
  });
  it('reapplies after a video surface change and follows native reset state', async () => {
    document.body.innerHTML =
      '<div class="xgplayer"><video src="a.mp4"></video><button id="danmaku" data-e2e="danmaku-switch" aria-checked="true"></button></div>';
    const counters = { immersive: { total: 0 }, danmaku: { total: 0 } };
    const layer = setup(URL, allFeatures(), counters);
    try {
      expect(counters.danmaku.total).toBe(1);
      expect(layer.getDiagnostics?.()?.danmaku).toBe('applied');
      document.querySelector('video')!.setAttribute('src', 'b.mp4');
      document.getElementById('danmaku')!.setAttribute('aria-checked', 'true');
      document.body.append(document.createElement('div'));
      await flush();
      expect(counters.danmaku.total).toBe(2);
      expect(layer.getDiagnostics?.()?.danmaku).toBe('applied');
      expect(layer.getDiagnostics?.()?.surfaceChanges).toBe(1);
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

describe('Douyin same-player surface identity (FIXTURE_VERIFIED)', () => {
  const MEDIA_EVENTS = ['loadstart', 'emptied', 'loadedmetadata', 'durationchange', 'playing'];

  const markup = (src = 'a.mp4') =>
    '<div data-e2e="feed-active-video"><div class="xgplayer">' +
    `<video id="video" src="${src}"></video>` +
    '<div class="xgplayer-immersive-switch-setting"><button class="xg-switch" id="clear" aria-checked="false"></button></div>' +
    '<button data-e2e="danmaku-switch" id="danmaku" aria-checked="true"></button>' +
    '</div></div>';

  function start(counters = { clear: { total: 0 }, danmaku: { total: 0 } }) {
    document.body.innerHTML = markup();
    bindToggle('clear', counters.clear);
    bindToggle('danmaku', counters.danmaku);
    const layer = createDouyinPlayerPreferences({ document, getUrl: () => URL }, allFeatures());
    layer.start();
    return { layer, counters };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('1. detects an active-player root swap and re-applies on the new surface', async () => {
    document.body.innerHTML =
      '<div data-e2e="feed-active-video"><div class="xgplayer"><video src="a.mp4"></video>' +
      '<div class="xgplayer-immersive-switch-setting"><button class="xg-switch" id="clearA" aria-checked="false"></button></div></div></div>' +
      '<div data-e2e="feed-video"><div class="xgplayer"><video src="b.mp4"></video>' +
      '<div class="xgplayer-immersive-switch-setting"><button class="xg-switch" id="clearB" aria-checked="false"></button></div></div></div>';
    const counters = { a: { total: 0 }, b: { total: 0 } };
    bindToggle('clearA', counters.a);
    bindToggle('clearB', counters.b);
    const layer = createDouyinPlayerPreferences({ document, getUrl: () => URL }, allFeatures());
    layer.start();
    expect(counters.a.total).toBe(1);
    expect(counters.b.total).toBe(0);
    const [first, second] = [...document.querySelectorAll('[data-e2e]')] as [Element, Element];
    first.setAttribute('data-e2e', 'feed-video');
    second.setAttribute('data-e2e', 'feed-active-video');
    await flush();
    expect(layer.getDiagnostics?.()?.surfaceChanges).toBe(1);
    expect(counters.b.total).toBe(1);
    layer.dispose();
  });

  it('2. detects a replaced video element under the same player root', async () => {
    const { layer, counters } = start();
    expect(counters.clear.total).toBe(1);
    const old = document.getElementById('video')!;
    const fresh = document.createElement('video');
    fresh.setAttribute('src', 'a.mp4');
    old.replaceWith(fresh);
    fresh.dispatchEvent(new Event('emptied'));
    await flush();
    expect(layer.getDiagnostics?.()?.surfaceChanges).toBe(1);
    layer.dispose();
  });

  it('3. detects a media-source change on the same video element', async () => {
    const { layer } = start();
    const video = document.getElementById('video')!;
    video.setAttribute('src', 'b.mp4');
    video.dispatchEvent(new Event('loadedmetadata'));
    await flush();
    expect(layer.getDiagnostics?.()?.surfaceChanges).toBe(1);
    layer.dispose();
  });

  it('4. detects a replaced clear-screen switch and re-initializes it', async () => {
    const { layer, counters } = start();
    expect(counters.clear.total).toBe(1);
    const old = document.getElementById('clear')!;
    const fresh = document.createElement('button');
    fresh.className = 'xg-switch';
    fresh.id = 'clear';
    fresh.setAttribute('aria-checked', 'false');
    old.replaceWith(fresh);
    bindToggle('clear', counters.clear);
    await flush();
    expect(layer.getDiagnostics?.()?.surfaceChanges).toBe(1);
    expect(counters.clear.total).toBe(2);
    expect(fresh.getAttribute('aria-checked')).toBe('true');
    layer.dispose();
  });

  it('5. detects a replaced danmaku switch and keeps the preference applied', async () => {
    const { layer, counters } = start();
    expect(counters.danmaku.total).toBe(1);
    const old = document.getElementById('danmaku')!;
    const fresh = document.createElement('button');
    fresh.id = 'danmaku';
    fresh.dataset.e2e = 'danmaku-switch';
    fresh.setAttribute('aria-checked', 'true');
    old.replaceWith(fresh);
    bindToggle('danmaku', counters.danmaku);
    await flush();
    expect(layer.getDiagnostics?.()?.surfaceChanges).toBe(1);
    expect(counters.danmaku.total).toBe(2);
    expect(fresh.getAttribute('aria-checked')).toBe('false');
    layer.dispose();
  });

  for (const event of MEDIA_EVENTS) {
    const index = 6 + MEDIA_EVENTS.indexOf(event);
    it(`${index}. re-checks the surface on a ${event} event without appended nodes`, async () => {
      const { layer } = start();
      const video = document.getElementById('video')!;
      video.setAttribute('src', 'b.mp4');
      video.dispatchEvent(new Event(event));
      await flush();
      expect(layer.getDiagnostics?.()?.surfaceChanges).toBe(1);
      layer.dispose();
    });
  }

  it('11. ignores media events from a destroyed video node', async () => {
    const { layer } = start();
    const video = document.getElementById('video')!;
    video.remove();
    await flush();
    const before = layer.getDiagnostics?.()?.surfaceChanges ?? 0;
    video.dispatchEvent(new Event('playing'));
    await flush();
    expect(layer.getDiagnostics?.()?.surfaceChanges).toBe(before);
    layer.dispose();
  });

  it('12. leaves an unchanged surface stable across repeated media events', async () => {
    const { layer, counters } = start();
    const video = document.getElementById('video')!;
    video.dispatchEvent(new Event('playing'));
    await flush();
    expect(layer.getDiagnostics?.()?.surfaceChanges).toBe(0);
    expect(counters.clear.total).toBe(1);
    layer.dispose();
  });
});
