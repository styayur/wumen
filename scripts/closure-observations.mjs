import { protectedRoute } from './public-targets.mjs';

export const states = ['off', 'default', 'continuity'];
export const routes = {
  douyin: {
    video: 'https://www.douyin.com/video/7710845137894608147',
    search: 'https://www.douyin.com/search/自然',
    curated: 'https://www.douyin.com/jingxuan',
    modal: 'https://www.douyin.com/jingxuan?modal_id=7710845137894608147',
    profile: null,
    note: null,
  },
  bilibili: {
    video: 'https://www.bilibili.com/video/BV1eY4YeCET9/',
    search: 'https://search.bilibili.com/all?keyword=中国科学院科学公开课',
    dynamic: 'https://t.bilibili.com/',
    home: 'https://www.bilibili.com/',
  },
  zhihu: {
    question: 'https://www.zhihu.com/question/19550225',
    column: 'https://zhuanlan.zhihu.com/p/635836016',
    home: 'https://www.zhihu.com/',
  },
};

// Each action is limited to a reviewed public route. A same-origin redirect
// to a challenge, private area or another page type stops the interaction.
export function publicPage(site, kind, raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || protectedRoute(u.pathname))
    return false;
  const path = u.pathname.replace(/\/+$/, '') || '/';
  if (site === 'douyin' && u.host === 'www.douyin.com') {
    const modal = u.searchParams.get('modal_id');
    if (kind === 'detail')
      return (
        /^\/(?:video|note)\/\d+$/.test(path) ||
        (/^\/search\/[^/]+$/.test(path) && /^\d+$/.test(modal))
      );
    if (kind === 'modal') return path === '/jingxuan' && /^\d+$/.test(modal);
    if (modal) return false;
    if (kind === 'search') return /^\/search\/[^/]+$/.test(path);
    if (kind === 'note') return /^\/note\/\d+$/.test(path);
    if (kind === 'profile')
      return /^\/user\/[\w-]+$/.test(path) && !/^\/user\/(?:self|me|settings)$/.test(path);
    if (kind === 'curated') return path === '/jingxuan';
    return kind === 'video' && /^\/video\/\d+$/.test(path);
  }
  if (site === 'bilibili') {
    if (kind === 'dynamic') return u.host === 't.bilibili.com' && path === '/';
    if (kind === 'search')
      return u.host === 'search.bilibili.com' && /^\/(?:all|video)$/.test(path);
    if (u.host !== 'www.bilibili.com') return false;
    if (kind === 'home') return path === '/';
    return ['video', 'detail'].includes(kind) && /^\/video\/BV\w+$/.test(path);
  }
  if (site === 'zhihu') {
    if (kind === 'column') return u.host === 'zhuanlan.zhihu.com' && /^\/p\/\d+$/.test(path);
    return (
      u.host === 'www.zhihu.com' &&
      (kind === 'home'
        ? path === '/'
        : kind === 'question' && /^\/question\/\d+(?:\/answer\/\d+)?$/.test(path))
    );
  }
  return false;
}

// Project only fixed tokens and counts. Never pass page text, links, diagnostics
// messages, traces, cookies, media sources or IDs into the result.
export function diagnostics(d) {
  if (!d) return null;
  const one = (value, allowed) => (allowed.includes(value) ? value : null);
  const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);
  const status = (s) =>
    one(s, [
      'AVAILABLE',
      'PARTIAL',
      'LOGIN_REQUIRED',
      'LOADING',
      'EMPTY',
      'LOAD_FAILED',
      'LAYOUT_CHANGED',
      'UNKNOWN',
    ]);
  const regions = {};
  for (const name of ['body', 'player', 'author', 'works', 'comments', 'feed', 'pagination']) {
    const value = status(d.availability?.regions?.[name]);
    if (value) regions[name] = value;
  }
  const resources = {};
  for (const key of [
    'eventListeners',
    'mutationObservers',
    'timers',
    'pendingTasks',
    'pageContexts',
    'ledgerEntries',
    'released',
  ]) {
    resources[key] = count(d.resourceCounters?.[key]);
  }
  return {
    running: d.running === true,
    status: one(d.status, ['running', 'restricted', 'error']),
    gate: one(d.gate?.gateType, [
      'none',
      'app-promo',
      'soft-login',
      'auth-required',
      'captcha',
      'risk-control',
      'paywall',
      'geo-restriction',
      'unknown',
    ]),
    intent: d.gate?.userInitiated === true,
    recoveryAttempts: count(d.gate?.recoveryAttempts),
    errors: count(d.errors?.length),
    page: one(d.corePerformance?.pageType, [
      'home',
      'search',
      'profile',
      'player',
      'detail',
      'live',
      'feed',
      'login',
      'unknown',
    ]),
    generation: count(d.corePerformance?.generation),
    availability: status(d.availability?.state),
    regions,
    resources,
  };
}

export function stopReason({ http, native, runtime }, state) {
  if (http && (http < 200 || http >= 400)) return 'http';
  if (!native) return 'route';
  if (native.challenge) return 'challenge';
  if (native.auth || native.overlay) return 'protected';
  if (native.editing || !native.foreground) return 'focus';
  if (native.hiddenProtected) return 'hidden-content';
  if (state === 'off') return native.marked ? 'unexpected-extension' : null;
  if (!runtime?.running || runtime.errors !== 0) return 'runtime';
  if (runtime.status !== 'running' || !['none', 'app-promo', 'soft-login'].includes(runtime.gate))
    return 'gate';
  return null;
}

// DOM evidence independent of Wumen's own content classifier. Serialize this
// closed function with page.evaluate, only after checking the public route.
export function nativeSnapshot() {
  const shown = (e) =>
    !!e.getClientRects().length &&
    getComputedStyle(e).visibility === 'visible' &&
    getComputedStyle(e).opacity !== '0';
  const count = (s, root = document) => [...root.querySelectorAll(s)].filter(shown).length;
  const root = document.querySelector('bili-comments')?.shadowRoot;
  const marker = '[data-wumen-hidden],[data-wumen-gate-login],[data-wumen-gate-promo]';
  const guard =
    'video,[data-e2e=user-post-list],[data-e2e=comment-list],[data-e2e=note-detail],[data-e2e=photo-detail],.QuestionHeader-title,.RichText,.Post-RichText,.header-avatar-unlogin-wrap,bili-comments';
  const links =
    '[data-e2e=user-post-list] a:is([href*="/video/"],[href*="/note/"]),[data-e2e=user-post-item]';
  const media = [...document.querySelectorAll('video')].filter(shown);
  return {
    challenge:
      /安全验证|访问异常|访问受限|验证码|安全中心|验证中心|人机验证|访问验证|verify you are human|captcha|access denied/i.test(
        document.title,
      ) ||
      count(
        '[data-sitekey],#captcha_container,.captcha_verify_container,.geetest_panel,iframe[src*="captcha" i]',
      ) > 0,
    verificationShell:
      !!document.querySelector('#root > iframe:only-child') &&
      count('iframe') === 1 &&
      !document.querySelector('main,[data-e2e="search-result"],a[href],form,video,input'),
    auth:
      count(
        'input[type=password],input[type=tel],input[autocomplete=one-time-code],.bili-mini-login,.signFlowModal,#login-panel,[id^="login-full-panel-"] > *',
      ) > 0,
    overlay:
      count(
        'dialog[open],[role=dialog],[aria-modal=true],.paywall,.vip-limit,.ad-showing,[data-wumen-restricted]:not([hidden])',
      ) > 0,
    editing: !!document.activeElement?.closest('input,textarea,select,form,[contenteditable]'),
    foreground: !document.hidden && document.hasFocus(),
    marked: document.querySelectorAll(marker).length,
    hiddenProtected: [...document.querySelectorAll(guard)].filter((el) => el.closest(marker))
      .length,
    scrollLocked: [document.documentElement, document.body].some(
      (el) => el && getComputedStyle(el).overflowY === 'hidden',
    ),
    visibleVideos: media.length,
    playing: media.filter((v) => !v.paused && !v.ended && v.readyState >= 2).length,
    article: count('.RichText,.Post-RichText,.AnswerItem'),
    author: count(
      '[data-e2e=user-info],[data-e2e=user-title],[data-e2e=user-detail] h1,.AuthorInfo-name,.up-name',
    ),
    works: count(links),
    noteImages: count('[data-e2e=note-detail] img,[data-e2e=photo-detail] img'),
    comments: count(
      '[data-e2e=comment-item],[data-e2e=comment-level-1],.CommentItem,.CommentContent,bili-comment-thread-renderer',
    ),
    shadowThreads: root ? count('bili-comment-thread-renderer', root) : 0,
    related: count('.recommend-list-v1 .video-page-card-small'),
    links: count('a[href*="/video/"],a[href*="/note/"]'),
    feed: count(
      '.bili-dyn-item,.bili-video-card,[data-e2e=search-card-video],[data-e2e=search-card-image],.TopstoryItem',
    ),
    pagination: count(
      '[data-e2e=pagination],[data-e2e=load-more],[data-e2e=video-comment-more],.pagination',
    ),
  };
}

export function findings(observation) {
  const { native: n, runtime: d } = observation;
  const result = [];
  if (!n || !d?.running) return result;
  if (n.hiddenProtected) result.push('protected-node-marked');
  if (d.errors > 0) result.push('runtime-errors');
  // Discrepancies are investigation leads, not a causal verdict or a PASS.
  if (n.challenge && d.gate === 'none') result.push('challenge-not-recognized');
  if ((n.comments || n.shadowThreads) && d.regions.comments === 'UNKNOWN')
    result.push('comments-not-recognized');
  if (n.related && d.regions.feed === 'UNKNOWN') result.push('related-not-recognized');
  if (n.works && d.regions.works === 'UNKNOWN') result.push('works-not-recognized');
  if (n.noteImages && d.regions.body === 'UNKNOWN') result.push('note-not-recognized');
  return result;
}
