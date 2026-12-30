import { activeFeatures } from './capabilities';
import type { MutationBatch } from '@/core/observation';
import type { ResourceScope } from '@/core/runtime';
import { requireSiteById } from '@/shared/sites';
import type { FeatureId, SiteId } from '@/shared/types';

export type PageType =
  'unknown' | 'home' | 'search' | 'detail' | 'player' | 'live' | 'login' | 'feed' | 'profile';

export interface PageContext {
  siteId: SiteId;
  pageType: PageType;
  /** In-memory route identity, not suitable for diagnostics or persistence. */
  routeKey: string;
  root: Element | null;
  content: Element | null;
  player: Element | null;
  feed: Element | null;
  generation: number;
  /** DOM discovery only; not a judgement about authentication or access. */
  state: 'unknown' | 'pending' | 'ready';
  /** Features supported by the observed context, not enabled settings or gate decisions. */
  capabilities: readonly FeatureId[];
}

type PageRoute = Pick<PageContext, 'pageType' | 'routeKey'>;

const REDNOTE_LOCALE =
  /^\/(?:zh|en|ja|ko|th|vi|es|fr|de|pt|ru|id|ms|ar|it|tr|nl|pl)(?:-[a-z]{2})?(?=\/|$)/i;

function pageTypeFor(siteId: SiteId, url: URL): PageType {
  const host = url.hostname;
  const path =
    (siteId === 'rednote' ? url.pathname.replace(REDNOTE_LOCALE, '') : url.pathname).replace(
      /\/+$/,
      '',
    ) || '/';

  const site = requireSiteById(siteId);
  if (site.semanticPrompts) {
    if (site.homepage !== url.origin + '/') return 'unknown';
    if (/\/(?:accounts|login|signup|auth|i\/flow)(?:\/|$)/.test(path)) return 'login';
    if (/^\/(?:results|search)(?:\/|$)/.test(path)) return 'search';
    if (siteId === 'medium' && /\/[\w-]+-[a-f0-9]{10,}$/.test(path)) return 'detail';
    if (siteId === 'linkedin' && /^\/posts\//.test(path)) return 'detail';
    if (siteId === 'quora' && /^\/[^/]+\/answer\//.test(path)) return 'detail';
    if (siteId === 'youtube' && /^\/shorts\//.test(path)) return 'detail';
    if (siteId === 'tiktok' && (path === '/explore' || path === '/foryou')) return 'feed';
    return path === '/'
      ? 'home'
      : /\/(?:post|p|reel|comments|status|video|pin|watch)(?:\/|$)/.test(path)
        ? 'detail'
        : 'profile';
  }
  switch (siteId) {
    case 'bilibili':
      if (host === 'live.bilibili.com') return 'live';
      if (host === 'search.bilibili.com') return 'search';
      if (host === 'space.bilibili.com') return /^\/\d+(?:\/|$)/.test(path) ? 'profile' : 'unknown';
      if (host === 't.bilibili.com')
        return path === '/' ? 'feed' : /^\/\d+$/.test(path) ? 'detail' : 'unknown';
      if (host !== 'www.bilibili.com' && host !== 'bilibili.com') break;
      if (/^\/login(?:\/|$)/i.test(path)) return 'login';
      if (/^\/(?:video|bangumi\/play)\/[^/]+/.test(path)) return 'player';
      if (/^\/(?:read\/(?:cv\d+|mobile\/\d+)|opus\/\d+)(?:\/|$)/.test(path)) return 'detail';
      if (/^\/search(?:\/|$)/.test(path)) return 'search';
      if (path === '/' || path === '/index.html') return 'home';
      break;
    case 'douyin':
      if (host === 'live.douyin.com') return 'live';
      if (host !== 'www.douyin.com' && host !== 'douyin.com') break;
      if (/^\/(?:login|passport)(?:\/|$)/i.test(path)) return 'login';
      if (/^\/live(?:\/|$)/.test(path)) return 'live';
      if (/^\/note\/\d+(?:\/|$)/.test(path)) return 'detail';
      if (
        /^\/(?:user\/[^/]+|search(?:\/.*)?)$/.test(path) &&
        /^\d+$/.test(url.searchParams.get('modal_id') ?? '')
      )
        return 'player';
      if (/^\/video\/\d+(?:\/|$)/.test(path)) return 'player';
      if (/^\/search(?:\/|$)/.test(path)) return 'search';
      if (/^\/user\/[^/]+/.test(path)) return 'profile';
      if (/^\/(?:jingxuan|recommend|follow)$/.test(path) || path === '/') {
        if (/^\d+$/.test(url.searchParams.get('modal_id') ?? '')) return 'player';
        return path === '/' ? 'home' : 'feed';
      }
      break;
    case 'zhihu':
      if (!['www.zhihu.com', 'zhihu.com', 'zhuanlan.zhihu.com'].includes(host)) break;
      if (/^\/(?:signin|signup|login)(?:\/|$)/i.test(path)) return 'login';
      if (/^\/(?:question|p)\/\d+(?:\/|$)/.test(path)) return 'detail';
      if (path === '/search') return 'search';
      if (/^\/people\/[^/]+/.test(path)) return 'profile';
      if (path === '/') return 'home';
      if (path === '/follow' || path === '/hot') return 'feed';
      break;
    case 'xiaohongshu':
    case 'rednote': {
      const domain = siteId === 'rednote' ? 'rednote.com' : 'xiaohongshu.com';
      if (host !== domain && host !== `www.${domain}`) break;
      if (/^\/(?:login|website-login)(?:\/|$)/i.test(path)) return 'login';
      if (/^\/(?:explore|discovery\/item)\/[^/]+/.test(path)) return 'detail';
      if (/^\/user\/profile\/[^/]+/.test(path)) return 'profile';
      if (path === '/search_result') return 'search';
      if (path === '/explore') return 'feed';
      if (path === '/') return 'home';
      break;
    }
    case 'weibo':
      if (host === 's.weibo.com') return 'search';
      if (host !== 'weibo.com' && host !== 'www.weibo.com') break;
      if (/^\/(?:login|newlogin|signup)(?:\/|$)/i.test(path)) return 'login';
      if (/^\/(?:detail|\d+)\/[^/]+/.test(path)) return 'detail';
      if (/^\/(?:u|profile)\/[^/]+/.test(path)) return 'profile';
      if (path === '/search') return 'search';
      if (path === '/hot' || path === '/mygroups') return 'feed';
      if (path === '/') return 'home';
      break;
  }
  return 'unknown';
}

/** Classify an absolute URL without reading the DOM, including at document_start. */
export function classifyPageRoute(siteId: SiteId, url: string | URL): PageRoute {
  let parsed: URL;
  try {
    parsed = typeof url === 'string' ? new URL(url) : url;
  } catch {
    return { pageType: 'unknown', routeKey: '' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { pageType: 'unknown', routeKey: '' };
  }
  return {
    pageType: pageTypeFor(siteId, parsed),
    // Query/hash can select different results, video parts, modals and SPA routes.
    routeKey: `${parsed.origin}${parsed.pathname}${parsed.search}${parsed.hash}`,
  };
}

interface PageSelectors {
  feed?: string;
  card?: string;
  search?: string;
  detail?: string;
  profile?: string;
  player?: string;
  playerContent?: string;
  live?: string;
}

const DOUYIN_NON_LIVE =
  ':not([data-e2e="live-player"], [data-e2e="live-player"] *, [data-e2e="feed-live"], [data-e2e="feed-live"] *)';
// A layout wrapper can contain both a decorative video and the active modal.
// Positive player evidence takes precedence over a header class on a wrapper.
export const DOUYIN_PLAYBACK_VIDEO = `video:not(header *, .header-ui *)${DOUYIN_NON_LIVE}, [data-e2e="feed-active-video"] video${DOUYIN_NON_LIVE}, .modalPlayer.xgplayer video${DOUYIN_NON_LIVE}`;

const NOTE_SELECTORS: PageSelectors = {
  feed: '.feeds-page, .explore-page',
  card: '.note-item',
  search: '.search-result-container',
  detail: '.note-content, .note-detail',
};

const SELECTORS: Partial<Record<SiteId, PageSelectors>> = {
  bilibili: {
    feed: '.recommended-container, .bili-feed4-layout, .bili-dyn-list',
    card: '.feed-card, .bili-video-card, .bili-dyn-item',
    search: '.search-page, .search-content, .video-list, .search-page-video',
    detail: '.article-content, .opus-module-content',
    player: '#bilibili-player, .bpx-player-container',
    playerContent: 'h1.video-title, .video-title',
    live: '#live-player, #live-player-ctnr, .web-player-module-area',
  },
  douyin: {
    feed: '#sliderVideo, [data-e2e="feed-list"]',
    card: '.discover-video-card-item',
    profile: '[data-e2e="user-detail"],[data-e2e="user-post-list"]',
    detail: '[data-e2e="note-detail"],[data-e2e="photo-detail"],[data-e2e="detail-video-info"]',
    search: '[data-e2e="search-result"], [data-e2e="search-card-video"]',
    player: '#sliderVideo, [data-e2e="feed-active-video"], .basePlayerContainer, .xgplayer',
    playerContent: '[data-e2e="video-desc"], .video-info-detail,[data-e2e="detail-video-info"]',
    live: '[data-e2e="live-player"],[data-e2e="living-container"]',
  },
  zhihu: {
    feed: '.Topstory-mainColumn, .Topstory-container',
    card: '.TopstoryItem,.HotItem',
    search: '.Search-container, .SearchResult-Card',
    detail: '.RichText, .QuestionHeader-title, .Post-RichTextContainer',
  },
  xiaohongshu: NOTE_SELECTORS,
  rednote: NOTE_SELECTORS,
  weibo: {
    feed: '.Feed',
    card: '.WB_text, .card-wrap',
    search: '#pl_feedlist_index',
    detail: '.detail_wbtext, .WB_detail .WB_text',
  },
};

function selectorsFor(siteId: SiteId): PageSelectors {
  if (SELECTORS[siteId]) return SELECTORS[siteId];
  const content = requireSiteById(siteId).contentSelectors.join(',');
  return { card: content, detail: content, search: content };
}
function find(scope: ParentNode, selector?: string): Element | null {
  return selector ? scope.querySelector(selector) : null;
}

function isFeedRoute(pageType: PageType): boolean {
  return (
    pageType === 'home' || pageType === 'feed' || pageType === 'search' || pageType === 'profile'
  );
}

/** Detect surface changes inside added subtrees, including unlabelled app
 * wrappers. A steady feed does not need rediscovery for each new card. */
export function contextChanged(context: PageContext, batch: MutationBatch): boolean {
  const { root, content, player, feed, pageType, siteId } = context;
  const surfaces = [root, content, player, feed];
  if (!root || surfaces.some((node) => node && !node.isConnected)) return true;
  if (pageType === 'unknown') return false;
  const s = selectorsFor(siteId);
  const watch: (string | undefined)[] = ['html,body,main,[role="main"]'];
  if (pageType === 'login') watch.push(...requireSiteById(siteId).loginSelectors);
  if (pageType === 'detail') watch.push(s.detail, 'article');
  if (pageType === 'live') watch.push(s.live);
  if (pageType === 'profile') watch.push(s.profile);
  if (pageType === 'search') watch.push(s.search);
  if (pageType === 'player') watch.push(s.player, s.playerContent, 'video');
  if (isFeedRoute(pageType) && pageType !== 'search') {
    watch.push(s.feed, '[role="feed"]');
    if (!content) watch.push(s.card);
    if (siteId === 'douyin' && pageType !== 'profile') watch.push(s.player, 'video');
  }
  const selector = watch.filter(Boolean).join(',');
  for (const [node, names] of batch.attributes) {
    if (!['role', 'class', 'id', 'data-e2e'].some((name) => names.has(name))) continue;
    if (surfaces.includes(node) || node.matches(selector)) return true;
  }
  const matches = (node: Element) =>
    node.matches(selector) || !!(node.childElementCount && node.querySelector(selector));
  if (batch.added.some(matches)) return true;
  return (
    !!player && batch.removed.some((node) => node.matches('video') || node.querySelector('video'))
  );
}

export function resolvePageContext(
  doc: Document,
  siteId: SiteId,
  url: string | URL,
  generation: number,
): PageContext {
  const route = classifyPageRoute(siteId, url);
  const { pageType } = route;
  const site = requireSiteById(siteId);
  const selectors = selectorsFor(siteId);
  const body = doc.body;
  const mainSelector = 'main, [role="main"]';
  // Avoid a document-wide fallback lookup when a site-specific surface
  // already identifies the root. Keep negative results for this read only.
  let main: Element | null | undefined;
  const findMain = () => {
    if (main === undefined) main = body?.querySelector(mainSelector) ?? null;
    return main;
  };
  let content: Element | null = null;
  let player: Element | null = null;
  let feed: Element | null = null;
  let login: Element | null = null;

  const playbackRoot = () => {
    if (siteId !== 'douyin') return body ? find(body, selectors.player) : null;
    const playable = ':not(header,header *, .header-ui, .header-ui *)' + DOUYIN_NON_LIVE;
    return (
      body?.querySelector(`[data-e2e="feed-active-video"]${DOUYIN_NON_LIVE}`) ??
      body?.querySelector(`.modalPlayer.xgplayer${DOUYIN_NON_LIVE}`) ??
      body?.querySelector(`:is(${selectors.player})${playable}`) ??
      null
    );
  };

  if (body) {
    if (pageType === 'login') {
      login = find(body, site.loginSelectors.join(', '));
    } else if (pageType === 'live') {
      // Live is a separate surface: do not reuse selectors for an ordinary feed player.
      player = find(body, selectors.live);
      content = player;
    } else if (pageType === 'player') {
      player =
        playbackRoot() ??
        findMain()?.querySelector(siteId === 'douyin' ? DOUYIN_PLAYBACK_VIDEO : 'video') ??
        null;
      content = find(body, selectors.playerContent) ?? player;
    } else if (pageType === 'detail') {
      content = find(body, selectors.detail) ?? findMain()?.querySelector('article') ?? null;
    } else if (pageType === 'search') {
      // Search results and home recommendations can coexist. Require result-specific evidence.
      content = feed = find(body, selectors.search);
    } else if (pageType === 'profile' && selectors.profile) {
      content = find(body, selectors.profile);
    } else if (isFeedRoute(pageType)) {
      feed = find(body, selectors.feed) ?? find(findMain() ?? body, '[role="feed"]');
      if (siteId === 'douyin' && (pageType === 'home' || pageType === 'feed')) {
        player = playbackRoot();
      }
      content = feed ?? player ?? find(findMain() ?? body, selectors.card);
    }
  }

  // Prefer a semantic container when it covers the discovered surfaces. If
  // player and content are siblings (e.g. Douyin), keep both in the root.
  const anchor = feed ?? player ?? content ?? login;
  const surfaces = [content, player, feed];
  // A lone recommendation card is evidence for a feed route, not its root.
  const cardOnly = isFeedRoute(pageType) && !feed && !player;
  let root = anchor ? (anchor.closest(mainSelector) ?? (cardOnly ? body : anchor)) : findMain();
  while (root) {
    const candidate = root;
    if (surfaces.every((node) => !node || candidate.contains(node))) break;
    root = root.parentElement;
  }
  root ??= body ?? doc.documentElement;

  const hasVideo =
    player &&
    (player.matches('video') ||
      player.querySelector(siteId === 'douyin' ? DOUYIN_PLAYBACK_VIDEO : 'video'));
  const capabilities = content ? activeFeatures(site, pageType, !!hasVideo) : [];
  return {
    ...route,
    siteId,
    root,
    content,
    player,
    feed,
    generation,
    state: pageType === 'unknown' ? 'unknown' : content || login ? 'ready' : 'pending',
    capabilities,
  };
}

/** Observe changes to the committed URL. Does not emit initially or patch history. */
export function watchRoutes(
  doc: Document,
  getUrl: () => string,
  callback: (url: string) => void,
  scope?: ResourceScope,
): () => void {
  const view = doc.defaultView;
  if (!view) return () => {};

  const navigation = (view as Window & { navigation?: EventTarget }).navigation;
  let previous = getUrl();
  const onCommit = (): void => {
    const url = getUrl();
    if (url === previous) return;
    previous = url;
    callback(url);
  };

  const listen = (target: EventTarget, type: string): (() => void) => {
    if (scope) return scope.listen(target, type, onCommit);
    target.addEventListener(type, onCommit);
    return () => target.removeEventListener(type, onCommit);
  };
  const releases = [listen(view, 'popstate'), listen(view, 'hashchange')];
  if (navigation) {
    releases.push(listen(navigation, 'currententrychange'), listen(navigation, 'navigatesuccess'));
  }
  return () => {
    for (const release of releases.splice(0)) release();
  };
}
