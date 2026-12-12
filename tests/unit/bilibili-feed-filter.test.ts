import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBilibiliFeedFilter } from '@/adapters/bilibili/feed-filter';
import type { SiteEnhancement } from '@/core/enhancement';
import { allFeatures } from '../helpers';

const HOME = 'https://www.bilibili.com/';
const LIVE_HOME = 'https://live.bilibili.com/';
const MARKER = 'data-wumen-live-hidden';

function setup(url = HOME, live = true): SiteEnhancement {
  const enhancement = createBilibiliFeedFilter(
    { document, getUrl: () => url },
    allFeatures({ live }),
  );
  enhancement.start();
  return enhancement;
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve(); // ObserverHub batches MutationObserver records in a microtask.
  vi.advanceTimersByTime(250);
}

describe('bilibili feed filter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.head.innerHTML = '';
    document.body.innerHTML = `
      <div class="feed-card" id="live">
        <div class="bili-video-card bili-live-card">
          <a href="https://live.bilibili.com/123">直播推荐</a>
        </div>
      </div>
      <div class="feed-card" id="normal">
        <div class="bili-video-card"><a href="https://www.bilibili.com/video/BV1">普通视频</a></div>
      </div>
      <div class="bili-video-card" id="linked-live">
        <a href="https://live.bilibili.com/456">直播</a>
      </div>
      <div class="feed-card" id="ad">
        <div class="bili-video-card"><a href="https://cm.bilibili.com/track">商业广告</a></div>
      </div>
      <div id="live_recommend_report">侧栏直播</div>
      <div id="bilibili-player"><video></video></div>
    `;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('hides live recommendation cards and keeps ordinary and ad cards untouched', () => {
    const enhancement = setup();

    expect(document.getElementById('live')?.getAttribute(MARKER)).toBe('live');
    expect(document.getElementById('linked-live')?.getAttribute(MARKER)).toBe('live');
    expect(document.getElementById('live_recommend_report')?.getAttribute(MARKER)).toBe('live');
    expect(document.getElementById('normal')?.hasAttribute(MARKER)).toBe(false);
    expect(document.getElementById('ad')?.hasAttribute(MARKER)).toBe(false);
    expect(document.getElementById('bilibili-player')?.hasAttribute(MARKER)).toBe(false);
    expect(document.querySelector('[data-wumen-live-style="bilibili"]')).not.toBeNull();

    enhancement.dispose();
    expect(document.querySelector(`[${MARKER}]`)).toBeNull();
    expect(document.querySelector('[data-wumen-live-style]')).toBeNull();
  });

  it('does not touch live pages', () => {
    const enhancement = setup(LIVE_HOME);

    expect(document.querySelector(`[${MARKER}]`)).toBeNull();
    expect(document.querySelector('[data-wumen-live-style]')).toBeNull();
    enhancement.dispose();
  });

  it('does nothing when the live feature is disabled', () => {
    const enhancement = setup(HOME, false);
    expect(document.querySelector(`[${MARKER}]`)).toBeNull();
    enhancement.dispose();
  });

  it('revalidates marks when a card stops being live', async () => {
    const enhancement = setup();
    expect(document.getElementById('normal')?.hasAttribute(MARKER)).toBe(false);

    document
      .getElementById('linked-live')
      ?.querySelector('a')
      ?.setAttribute('href', 'https://www.bilibili.com/video/BV2');
    await flush();

    expect(document.getElementById('linked-live')?.hasAttribute(MARKER)).toBe(false);
    expect(document.getElementById('live')?.getAttribute(MARKER)).toBe('live');
    enhancement.dispose();
  });

  it('handles added roots and descendants, then restores ancestor and detached markers', async () => {
    const enhancement = setup();
    const scans = vi.spyOn(document, 'querySelectorAll');
    const card = document.createElement('article');
    card.className = 'feed-card';
    card.innerHTML = '<div class="bili-video-card"><a href="//live.bilibili.com/1">live</a></div>';
    const standalone = document.createElement('div');
    standalone.className = 'bili-video-card bili-live-card';
    document.body.append(card, standalone);
    await flush();
    expect(card.getAttribute(MARKER)).toBe('live');
    expect(standalone.getAttribute(MARKER)).toBe('live');
    expect(card.firstElementChild?.hasAttribute(MARKER)).toBe(false);

    card.querySelector('a')?.remove();
    standalone.remove();
    await flush();
    expect(card.hasAttribute(MARKER)).toBe(false);
    expect(standalone.hasAttribute(MARKER)).toBe(false);
    expect(scans).not.toHaveBeenCalled();
    scans.mockRestore();
    enhancement.dispose();
  });

  it('protects player ancestors and descendants, including sidebar candidates', async () => {
    const enhancement = setup();
    const card = document.getElementById('linked-live')!;
    const player = document.createElement('div');
    player.className = 'bpx-player-video-area';
    const sidebar = document.getElementById('live_recommend_report')!;
    player.append(sidebar);
    card.append(player);
    await flush();
    expect(card.hasAttribute(MARKER)).toBe(false);
    expect(sidebar.hasAttribute(MARKER)).toBe(false);

    player.remove();
    await flush();
    expect(card.getAttribute(MARKER)).toBe('live');
    expect(sidebar.hasAttribute(MARKER)).toBe(false);
    enhancement.dispose();
  });

  it('does not mistake unrelated links containing a live URL for live cards', () => {
    document.querySelector('#normal a')?.setAttribute('href', '/video/BV1?ref=live.bilibili.com');
    const enhancement = setup();
    expect(document.getElementById('normal')?.hasAttribute(MARKER)).toBe(false);
    enhancement.dispose();
  });
});
