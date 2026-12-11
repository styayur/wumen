import type { EnhancementEnvironment, SiteEnhancement } from '@/core/enhancement';
import type { FeatureFlags } from '@/shared/types';

const FEED_CARD = '.feed-card, .bili-video-card';
const SIDEBAR_LIVE = [
  '#live_recommend_report',
  '#live_recommand_report',
  '.video-container-v1 .pop-live-small-mode',
].join(', ');
const HIDE_MARKER = 'data-wumen-live-hidden';
const SYNC_DEBOUNCE_MS = 200;
const PLAYER_SCOPE = '#bilibili-player, .bpx-player-container, .bpx-player-video-area';

function isLiveCard(card: Element): boolean {
  if (card.matches('.bili-live-card')) {
    return true;
  }
  try {
    return card.querySelector('a[href*="live.bilibili.com"]') !== null;
  } catch {
    return false;
  }
}

export function createBilibiliFeedFilter(
  env: EnhancementEnvironment,
  features: FeatureFlags,
): SiteEnhancement {
  const doc = env.document;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let observer: MutationObserver | null = null;
  let style: HTMLStyleElement | null = null;
  let disposed = false;
  const marked = new Set<Element>();

  const active = (): boolean => {
    if (features.live !== true || disposed) {
      return false;
    }
    try {
      const host = new URL(env.getUrl(), 'https://www.bilibili.com/').hostname;
      // Live pages are the destination, never filtered.
      return host !== 'live.bilibili.com';
    } catch {
      return false;
    }
  };

  const ensureStyle = (): void => {
    if (style?.isConnected) {
      return;
    }
    style = doc.createElement('style');
    style.setAttribute('data-wumen-live-style', 'bilibili');
    style.textContent = `[${HIDE_MARKER}]{display:none!important}`;
    (doc.head ?? doc.documentElement).append(style);
  };

  const mark = (element: Element): void => {
    if (element.hasAttribute(HIDE_MARKER)) {
      return;
    }
    ensureStyle();
    element.setAttribute(HIDE_MARKER, 'live');
    marked.add(element);
  };

  const sync = (): void => {
    if (!active()) {
      return;
    }
    const next = new Set<Element>();

    let cards: Element[] = [];
    try {
      cards = Array.from(doc.querySelectorAll(FEED_CARD));
    } catch {
      cards = [];
    }
    for (const card of cards) {
      if (!isLiveCard(card) || card.closest(PLAYER_SCOPE)) {
        continue;
      }
      const target =
        card.closest('.feed-card') ??
        (card.matches('.bili-video-card') ? card : card.closest('.bili-video-card'));
      if (target) {
        next.add(target);
      }
    }

    try {
      for (const element of doc.querySelectorAll(SIDEBAR_LIVE)) {
        next.add(element);
      }
    } catch {
      // Selector support is stable in Chromium; ignore defensively.
    }

    for (const element of [...marked]) {
      if (!element.isConnected || !next.has(element)) {
        element.removeAttribute(HIDE_MARKER);
        marked.delete(element);
      }
    }
    for (const element of next) {
      mark(element);
    }

    if (marked.size === 0) {
      style?.remove();
      style = null;
    }
  };

  const schedule = (): void => {
    if (disposed || timer !== null) {
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      sync();
    }, SYNC_DEBOUNCE_MS);
  };

  return {
    start(): void {
      if (doc.documentElement) {
        observer = new MutationObserver(schedule);
        observer.observe(doc.documentElement, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['class', 'href'],
        });
      }
      sync();
    },
    dispose(): void {
      disposed = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      observer?.disconnect();
      observer = null;
      for (const element of marked) {
        element.removeAttribute(HIDE_MARKER);
      }
      marked.clear();
      style?.remove();
      style = null;
    },
  };
}
