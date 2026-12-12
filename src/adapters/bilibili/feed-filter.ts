import type { EnhancementEnvironment, SiteEnhancement } from '@/core/enhancement';
import { ObserverHub } from '@/core/observation';
import { resolvePageContext, type PageContext } from '@/core/page-context';
import { validateRuleSpec, type BilibiliProceduralHideRuleSpec } from '@/core/rule-spec';
import { ResourceRegistry, ResourceScope, TaskScheduler } from '@/core/runtime';
import type { FeatureFlags } from '@/shared/types';

const FEED_CARD = '.feed-card, .bili-video-card';
const SIDEBAR_LIVE =
  '#live_recommend_report, #live_recommand_report, .video-container-v1 .pop-live-small-mode';
const LIVE_EVIDENCE = '.bili-live-card, a[href*="live.bilibili.com" i]';
const HIDE_MARKER = 'data-wumen-live-hidden';
const OWNER = 'data-wumen-live-owner';
let nextOwner = 0;
const SYNC_DEBOUNCE_MS = 200;

export const BILIBILI_LIVE_SPEC = {
  id: 'bilibili-live-recommendations',
  siteId: 'bilibili',
  featureId: 'live',
  pageTypes: ['unknown', 'home', 'search', 'detail', 'player', 'feed', 'profile'],
  match: { selector: `${FEED_CARD}, ${SIDEBAR_LIVE}`, predicate: 'bilibili-live-card' },
  protect: {
    selectors: ['#bilibili-player', '.bpx-player-container', '.bpx-player-video-area', 'video'],
  },
  action: { kind: 'procedural-hide' },
  priority: 60,
  confidence: 'high',
  source: { name: 'wumen:observed:2026-12', version: '0.5.0' },
  lifecycle: 'page',
  reversible: true,
} as const satisfies BilibiliProceduralHideRuleSpec;

const spec = BILIBILI_LIVE_SPEC;
const protection = spec.protect.selectors.join(', ');

function isLiveEvidence(element: Element): boolean {
  if (element.matches('.bili-live-card')) return true;
  if (!element.matches('a[href]')) return false;
  try {
    const url = new URL(element.getAttribute('href')!, 'https://www.bilibili.com/');
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.hostname === 'live.bilibili.com'
    );
  } catch {
    return false;
  }
}

export function createBilibiliFeedFilter(
  env: EnhancementEnvironment,
  features: FeatureFlags,
): SiteEnhancement {
  const doc = env.document;
  validateRuleSpec(spec, { document: doc });
  const runtime = env.runtime;
  const hub = runtime?.hub ?? ObserverHub.forDocument(doc);
  const scope = runtime?.scope.child() ?? new ResourceScope(new ResourceRegistry());
  const scheduler = runtime?.scheduler ?? new TaskScheduler();
  const marked = new Set<Element>();
  const owner = 'b' + (++nextOwner).toString(36) + '-' + Date.now().toString(36);
  function owns(card: Element): boolean {
    return card.getAttribute(OWNER) === owner && card.getAttribute(HIDE_MARKER) === 'live';
  }
  function release(card: Element): void {
    if (card.getAttribute(OWNER) === owner) {
      if (card.getAttribute(HIDE_MARKER) === 'live') card.removeAttribute(HIDE_MARKER);
      card.removeAttribute(OWNER);
    }
    marked.delete(card);
  }
  const pending = new Set<Element>();
  // Also keep protected live candidates so removing protection can reveal them.
  const liveCandidates = new Set<Element>();
  const wrappers = new WeakSet<Element>();
  const playerContainers = new WeakSet<Element>();
  let style: HTMLStyleElement | null = null;
  let started = false;
  let disposed = false;
  let seeded = false;
  let fallback: PageContext | undefined;
  let lastPlayer: Element | null | undefined;

  const evaluate = (): void => {
    if (disposed) return;
    let url: URL | undefined;
    try {
      url = new URL(env.getUrl(), 'https://www.bilibili.com/');
    } catch {
      // Unknown destinations are not filtered.
    }
    if (!runtime && url && fallback?.routeKey !== url.href) {
      fallback = resolvePageContext(doc, spec.siteId, url, 0);
    }
    const context = runtime?.getContext() ?? fallback;
    const active =
      features[spec.featureId] &&
      (runtime?.allows(spec.featureId) ?? true) &&
      url &&
      (url.hostname === 'bilibili.com' || url.hostname.endsWith('.bilibili.com')) &&
      url.hostname !== 'live.bilibili.com' &&
      context &&
      spec.pageTypes.some((type) => type === context.pageType);

    if (!active) {
      seeded = false;
      pending.clear();
      liveCandidates.clear();
    } else if (!seeded && doc.documentElement) {
      seeded = true;
      // The sidebar and feed may be siblings, and neither need exist at document_start.
      collect(doc.documentElement, spec.match.selector);
    }
    const player = context?.player?.isConnected ? context.player : null;
    if (active && player !== lastPlayer) {
      for (const card of liveCandidates) {
        if (
          [lastPlayer, player].some((node) => node && (node.contains(card) || card.contains(node)))
        ) {
          pending.add(card);
        }
      }
    }
    lastPlayer = player;

    const hide: Element[] = [];
    const restore: Element[] = active ? [] : [...marked];
    scheduler.countNodes(pending.size);
    for (const card of pending) {
      liveCandidates.delete(card);
      let shouldHide = false;
      if (card.isConnected && card.matches(spec.match.selector)) {
        const sidebar = card.matches(SIDEBAR_LIVE);
        const wrapper = card.parentElement?.closest('.feed-card');
        const live =
          spec.match.predicate === 'bilibili-live-card' &&
          (sidebar ||
            isLiveEvidence(card) ||
            Array.from(card.querySelectorAll(LIVE_EVIDENCE)).some(isLiveEvidence));
        if (live) {
          const sidebarWrapper = sidebar && card.parentElement?.closest('.video-container-v1');
          if (sidebarWrapper) wrappers.add(sidebarWrapper);
          const playerContainer = card.closest(protection);
          if (playerContainer) playerContainers.add(playerContainer);
          liveCandidates.add(card);
          shouldHide =
            spec.action.kind === 'procedural-hide' &&
            !runtime?.protects?.(card) &&
            (sidebar || card.matches('.feed-card') || !wrapper) &&
            !playerContainer &&
            !card.querySelector(protection) &&
            !(player && (player.contains(card) || card.contains(player)));
        }
      }
      if (
        shouldHide &&
        !marked.has(card) &&
        !card.hasAttribute(HIDE_MARKER) &&
        !card.hasAttribute(OWNER)
      )
        hide.push(card);
      if (marked.has(card) && (!shouldHide || !owns(card))) restore.push(card);
    }
    pending.clear();
    if (!hide.length && !restore.length && (!marked.size || style?.isConnected)) return;
    hub.write(() => {
      for (const card of restore) release(card);
      if ((hide.length || marked.size) && doc.documentElement && !style?.isConnected) {
        style = doc.createElement('style');
        style.setAttribute('data-wumen-live-style', spec.siteId);
        // Declarative media protection also covers the interval between a
        // native player mount and the next procedural revalidation.
        style.textContent = `[${OWNER}="${owner}"][${HIDE_MARKER}="live"]:not(:has(${protection})){display:none!important}`;
        (doc.head ?? doc.documentElement).append(style);
      }
      for (const card of hide) {
        card.setAttribute(OWNER, owner);
        card.setAttribute(HIDE_MARKER, 'live');
        marked.add(card);
      }
      if (!marked.size) {
        style?.remove();
        style = null;
      }
    });
  };

  function collect(root: Element, selector: string): void {
    const add = (element: Element): void => {
      pending.add(element);
      if (element.matches('.feed-card, .video-container-v1')) wrappers.add(element);
    };
    if (root.matches(selector)) add(root);
    root.querySelectorAll(selector).forEach(add);
  }

  function addAncestors(element: Element): void {
    for (
      let card = element.closest(spec.match.selector);
      card;
      card = card.parentElement?.closest(spec.match.selector) ?? null
    ) {
      pending.add(card);
      if (card.matches('.feed-card')) wrappers.add(card);
    }
  }

  return {
    getRuleStats() {
      const matched = style?.isConnected
        ? [...marked].filter((card) => card.isConnected && owns(card)).length
        : 0;
      return matched ? [{ ruleId: spec.id, matched }] : [];
    },
    refresh() {
      if (!started || disposed || !features[spec.featureId]) return;
      for (const card of liveCandidates) pending.add(card);
      evaluate();
    },
    start(): void {
      if (started || disposed) return;
      started = true;
      scope.add('dom', () => {
        disposed = true;
        pending.clear();
        liveCandidates.clear();
        hub.write(() => {
          for (const card of marked) release(card);
          marked.clear();
          style?.remove();
          style = null;
        });
      });
      if (!features[spec.featureId]) return;
      hub.subscribe(
        scope,
        (batch) => {
          for (const root of batch.added) {
            if (!root.isConnected) continue;
            collect(root, spec.match.selector);
            if (root.matches('.video-container-v1')) wrappers.add(root);
            addAncestors(root);
          }
          for (const parent of batch.parents) addAncestors(parent);
          for (const [element, attrs] of batch.attributes) {
            if (liveCandidates.has(element)) pending.add(element);
            addAncestors(element);
            if (
              attrs.has('class') &&
              (wrappers.has(element) || element.matches('.feed-card, .video-container-v1'))
            ) {
              wrappers.add(element);
              collect(element, `${FEED_CARD}, .pop-live-small-mode`);
            }
            if (
              (attrs.has('class') || attrs.has('id')) &&
              (playerContainers.has(element) || element.matches(protection))
            ) {
              for (const card of liveCandidates) {
                if (element.contains(card)) pending.add(card);
              }
            }
          }
          if (batch.removed.length) {
            for (const card of liveCandidates) {
              if (!card.isConnected) pending.add(card);
            }
          }
          if (
            pending.size ||
            (style && !style.isConnected) ||
            (!seeded && doc.documentElement) ||
            (runtime &&
              (!runtime.allows(spec.featureId) || runtime.getContext().player !== lastPlayer))
          ) {
            scheduler.schedule(scope, spec.id, evaluate, SYNC_DEBOUNCE_MS);
          }
        },
        { attributes: ['class', 'href', 'id'] },
      );
      evaluate();
    },
    dispose(): void {
      disposed = true;
      scope.dispose();
    },
  };
}
