import { isElementRendered } from '@/core/gate-intelligence/content-verifier';
import type { PageType } from '@/core/page-context';
import { planFor, type Region } from '@/core/page-context/capabilities';
import type { SiteDefinition } from '@/shared/types';

export type { Region };
export type AvailabilityState =
  | 'AVAILABLE'
  | 'PARTIAL'
  | 'LOGIN_REQUIRED'
  | 'LOADING'
  | 'EMPTY'
  | 'LOAD_FAILED'
  | 'LAYOUT_CHANGED'
  | 'UNKNOWN';
export interface ContentReport {
  state: AvailabilityState;
  regions: Partial<Record<Region, AvailabilityState>>;
}

// Evidence inside these surfaces is local. Login/advertising rules may not
// consume a work, a pagination barrier, or a comment as a dismissible offer.
export const LOCAL_BOUNDARY =
  '[data-e2e="user-post-list"],[data-e2e="comment-list"],[data-e2e="comment-item"],[data-e2e="pagination"],[data-e2e="load-more"],[data-e2e="video-comment-more"],[data-e2e="detail-video-info"],[data-e2e="note-detail"],[data-e2e="photo-detail"],ytd-comments,.Comments-container,.CommentList,.pagination,[role="navigation"][aria-label*="page" i]';
export const WORKS =
  '[data-e2e="user-post-list"] a[href*="/video/"],[data-e2e="user-post-list"] a[href*="/note/"],[data-e2e="user-post-item"],[data-e2e="user-detail"] a[href^="/video/"],[data-e2e="user-detail"] a[href^="/note/"]';
export const DY_BODY = '[data-e2e="video-desc"],.video-info-detail,[data-e2e="detail-video-info"]';
export const DY_AUTHOR =
  '[data-e2e="user-info"],[data-e2e="user-title"],[data-e2e="user-detail"] h1,[data-e2e="feed-video-nickname"],[data-e2e="live-room-nickname"]';
export const DY_NOTE = '[data-e2e="note-detail"],[data-e2e="photo-detail"]';
export const DY_SEARCH = '[data-e2e="search-card-video"],[data-e2e="search-card-image"]';
export const DY_FEED =
  '[data-e2e="feed-active-video"] video,#sliderVideo video,.modalPlayer.xgplayer video';
const PAGINATION =
  '[data-e2e="pagination"],[data-e2e="load-more"],[data-e2e="video-comment-more"],.pagination,nav[aria-label*="pagination" i],ytd-continuation-item-renderer';
const STATUS =
  '[role="alert"],[role="status"],[aria-busy="true"],[data-e2e="empty"],[data-e2e="load-error"],[data-e2e="login-required"],.empty-state,.load-error';
const COMMENTS =
  '[data-e2e="comment-list"],.Comments-container,.CommentList,ytd-comments,[data-e2e="comment-list-container"],bili-comments';
const MESSAGES: [AvailabilityState, RegExp][] = [
  [
    'LOGIN_REQUIRED',
    /^(?:请先登录|登录后(?:可)?(?:查看|继续|加载)|登录以(?:查看|继续)|仅登录用户|登入後查看|(?:sign|log) in to (?:see|view|load|continue)|ログインが必要)/i,
  ],
  [
    'LOAD_FAILED',
    /^(?:网络异常|加载失败|请求失败|加载出错|couldn.t load|failed to load|something went wrong|network error)/i,
  ],
  [
    'EMPTY',
    /^(?:(?:该用户)?(?:还)?(?:暂时|暂)?(?:还)?(?:没有|无)(?:发布)?(?:任何)?(?:作品|评论|内容|结果)|no (?:posts?|comments?|results?|videos?)\b)/i,
  ],
  ['LOADING', /^(?:正在加载|加载中|loading[.… ]*$)/i],
];

function signal(el: Element): AvailabilityState {
  if (el.matches('[data-e2e="login-required"]')) return 'LOGIN_REQUIRED';
  if (el.matches('[data-e2e="load-error"],.load-error')) return 'LOAD_FAILED';
  if (el.matches('[aria-busy="true"]')) return 'LOADING';
  const text = (el.textContent ?? '').trim();
  if (text.length <= 100) for (const [state, re] of MESSAGES) if (re.test(text)) return state;
  return 'UNKNOWN';
}

interface Surface {
  root?: string;
  items: string;
}
function surface(site: SiteDefinition, page: PageType, region: Region): Surface {
  const dy = site.id === 'douyin';
  const fallback = site.contentSelectors.join(',');
  switch (region) {
    case 'author':
      return {
        items: dy
          ? DY_AUTHOR
          : '.AuthorInfo-name,.up-name,ytd-video-owner-renderer,[data-e2e="user-title"],[rel="author"]',
      };
    case 'works':
      return dy ? { root: '[data-e2e="user-post-list"]', items: WORKS } : { items: fallback };
    case 'player':
      return {
        items: dy
          ? page === 'live'
            ? '[data-e2e="living-container"] video,[data-e2e="live-player"] video'
            : page === 'player'
              ? DY_FEED + ',[data-e2e="player-container"] video,.xgplayer video,main > video'
              : DY_FEED
          : site.id === 'youtube'
            ? 'ytd-watch-flexy #movie_player video,ytd-reel-video-renderer[is-active] video'
            : site.id === 'bilibili'
              ? '#bilibili-player video,.bpx-player-container video,#live-player video'
              : 'main video',
      };
    case 'body':
      return {
        items: dy
          ? page === 'detail'
            ? ':is(' + DY_NOTE + ') img,' + DY_BODY
            : DY_BODY
          : site.id === 'zhihu'
            ? '.RichText,.Post-RichText'
            : site.id === 'bilibili'
              ? '.article-content,.opus-module-content,h1.video-title'
              : site.id === 'youtube'
                ? 'ytd-watch-metadata h1'
                : site.id === 'tiktok'
                  ? '[data-e2e="video-desc"]'
                  : fallback,
      };
    case 'comments':
      return {
        root: COMMENTS,
        items:
          '[data-e2e="comment-item"],[data-e2e="comment-level-1"],ytd-comment-thread-renderer,.CommentItem,.CommentContent,bili-comment-thread-renderer',
      };
    case 'pagination':
      return {
        root: PAGINATION,
        items: 'button:enabled,a[href],[role="button"]:not([aria-disabled="true"])',
      };
    case 'feed':
      return dy
        ? page === 'search'
          ? { root: '[data-e2e="search-result"]', items: DY_SEARCH }
          : {
              root: '[data-e2e="feed-list"],[data-e2e="related-video"]',
              items:
                '.discover-video-card-item,[data-e2e="aweme-relate"],[data-e2e="feed-item"] [data-e2e="video-desc"]',
            }
        : {
            root: '[role="feed"]',
            items:
              site.id === 'bilibili'
                ? '.bili-video-card,.bili-dyn-item,.video-item,.recommend-list-v1 .video-page-card-small'
                : site.id === 'zhihu'
                  ? '.TopstoryItem,.SearchResult-Card,.HotItem'
                  : fallback,
          };
  }
}

function mediaState(el: Element): AvailabilityState {
  if (el.localName === 'video') {
    const v = el as HTMLVideoElement;
    return v.error
      ? 'LOAD_FAILED'
      : v.readyState >= 2
        ? 'AVAILABLE'
        : v.networkState === 2
          ? 'LOADING'
          : 'UNKNOWN';
  }
  const image = el as HTMLImageElement;
  return image.naturalWidth > 0 && image.naturalHeight > 0
    ? 'AVAILABLE'
    : !image.complete
      ? 'LOADING'
      : 'UNKNOWN';
}

// Called only for diagnostics. Never export node identities, text, titles or links.
function inspect(
  doc: Document,
  region: Region,
  { root, items }: Surface,
  rendered: (node: Element) => boolean,
): AvailabilityState {
  let container: Element | undefined;
  if (root) {
    const candidates = doc.querySelectorAll(root);
    for (let i = 0; i < Math.min(candidates.length, 8); i++) {
      if (rendered(candidates[i]!)) {
        container = candidates[i];
        break;
      }
    }
  }
  let notice: AvailabilityState = 'UNKNOWN';
  if (container) {
    const signals = container.querySelectorAll(STATUS);
    for (let i = 0; i <= Math.min(signals.length, 8); i++) {
      const el: Element = i === 0 ? container : signals[i - 1]!;
      if ((i > 0 && !rendered(el)) || (region !== 'pagination' && el.closest(PAGINATION))) continue;
      if (
        el === container &&
        el.childElementCount &&
        !el.matches(STATUS) &&
        region !== 'pagination'
      )
        continue;
      notice = signal(el);
      if (notice !== 'UNKNOWN') break;
    }
  }
  if (region === 'pagination') {
    if (!container || notice !== 'UNKNOWN') return notice;
    if (container.matches(items)) return 'AVAILABLE';
  }
  // The Bilibili host can be visible while it contains only a spinner.
  // Inspect open roots only. Never read the body of a comment.
  if (
    region === 'comments' &&
    container?.localName === 'bili-comments' &&
    container.shadowRoot &&
    !container.closest('[inert],.skeleton,form')
  ) {
    const threads = container.shadowRoot.querySelectorAll('bili-comment-thread-renderer');
    for (let i = 0; i < Math.min(threads.length, 8); i++) {
      const item = threads[i]!;
      if (rendered(item) && !item.closest('[inert],.skeleton,[aria-busy="true"]'))
        return notice === 'UNKNOWN' ? 'AVAILABLE' : 'PARTIAL';
    }
  }
  const entries = (region === 'pagination' ? container! : doc).querySelectorAll(items);
  let value: AvailabilityState = 'UNKNOWN';
  for (let i = 0; i < Math.min(entries.length, 16); i++) {
    const el = entries[i]!;
    if (
      !rendered(el) ||
      el.closest('form,nav[aria-hidden=true],[inert],.skeleton,[data-e2e="feed-ad"]')
    )
      continue;
    if (el.matches('video,img')) value = mediaState(el);
    else if (
      region === 'pagination' ||
      el.textContent?.trim() ||
      el.querySelector('time') ||
      el.matches('time')
    )
      value = 'AVAILABLE';
    else {
      const img = el.querySelector('img');
      if (img && rendered(img)) value = mediaState(img);
    }
    if (value === 'AVAILABLE') return notice === 'UNKNOWN' ? 'AVAILABLE' : 'PARTIAL';
  }
  return notice !== 'UNKNOWN' ? notice : value;
}

export function inspectContent(
  doc: Document,
  site: SiteDefinition,
  page: PageType,
  blockedLogin = false,
): ContentReport {
  const plan = planFor(site, page);
  const regions: ContentReport['regions'] = {};
  if (page === 'login') return { state: 'LOGIN_REQUIRED', regions };
  if (!plan.regions.length) return { state: 'UNKNOWN', regions };
  // All checks are synchronous, read-only and on the same document. Never
  // carry computed styles into gate decisions, writes, or subsequent reports.
  const options = { ignoreOwnedHides: false, styles: new WeakMap<Element, CSSStyleDeclaration>() };
  const rendered = (node: Element) => isElementRendered(node, options);
  for (const key of plan.regions)
    regions[key] = inspect(doc, key, surface(site, page, key), rendered);
  const primary: Region =
    plan.kind === 'profile' ? 'works' : plan.kind === 'feed' ? 'feed' : plan.regions[0]!;
  const main = regions[primary] ?? 'UNKNOWN';
  const useful = (key: Region) => regions[key] === 'AVAILABLE' || regions[key] === 'PARTIAL';
  const supporting =
    (primary === 'player' && (page === 'home' || page === 'feed') && useful('feed')) ||
    plan.regions.some((k) => k !== 'pagination' && k !== 'comments' && k !== 'feed' && useful(k));
  const limited = plan.regions.some((k) =>
    ['LOGIN_REQUIRED', 'LOAD_FAILED', 'PARTIAL'].includes(regions[k] ?? ''),
  );
  let state = main;
  if (useful(primary)) state = limited || blockedLogin ? 'PARTIAL' : main;
  else if (supporting) state = 'PARTIAL';
  else if (blockedLogin) state = 'LOGIN_REQUIRED';
  else if (main === 'UNKNOWN') {
    // A settled, populated main with unrecognised structure is evidence of
    // drift. A missing root, a skeleton or a deferred mount alone is not.
    const area = doc.querySelector('main,[role="main"]');
    if (doc.readyState === 'loading' || area?.matches('[aria-busy=true]')) state = 'LOADING';
    else if (
      area &&
      rendered(area) &&
      area.querySelector('article,section,[role=feed]') &&
      !area.querySelector('form,dialog,[role=dialog],.skeleton,[aria-busy=true]') &&
      (area.textContent?.trim().length ?? 0) > 100
    )
      state = 'LAYOUT_CHANGED';
  }
  return { state, regions };
}
