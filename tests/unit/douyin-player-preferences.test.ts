import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDouyinPlayerPreferences } from '@/adapters/douyin/player-preferences';
import type { SiteEnhancement } from '@/core/enhancement';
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
});
