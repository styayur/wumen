import { DY_AUTHOR, DY_BODY, DY_SEARCH, DY_FEED, DY_NOTE, WORKS } from '@/core/content';
import { classifyPageRoute, DOUYIN_PLAYBACK_VIDEO } from '@/core/page-context';
import type { GateProbes } from '@/core/gate-intelligence/probes';
import {
  combineProbes,
  nowStamp,
  probeCards,
  probeImages,
  probeText,
  probeVideo,
} from '@/core/gate-intelligence/content-verifier';
import type {
  ContentProbe,
  ContentProbeResult,
  GateProfile,
  GateSelectorSignal,
} from '@/core/gate-intelligence/types';
import type { SocialSiteId } from '@/shared/social-sites';
import type { SiteId } from '@/shared/types';

function unknownContent(label: string): ContentProbeResult {
  return {
    availability: 'unknown',
    confidence: 'low',
    evidence: [
      {
        source: 'content',
        value: `content:${label}:not-probed`,
        confidence: 'low',
        timestamp: nowStamp(),
      },
    ],
  };
}

function emptyOnLoginRoute(label: string): ContentProbeResult {
  return {
    availability: 'empty',
    confidence: 'high',
    evidence: [
      {
        source: 'content',
        value: `content:${label}:login-route`,
        confidence: 'high',
        timestamp: nowStamp(),
      },
    ],
  };
}

function probeFor(
  detect: (url: URL) => string,
  inspect: (doc: Document, pageType: string, probes?: GateProbes) => ContentProbeResult,
): ContentProbe {
  return {
    detectPageType(_doc: Document, url: string): string {
      try {
        return detect(new URL(url));
      } catch {
        return 'other';
      }
    },
    inspect(
      doc: Document,
      _url: string,
      pageType: string,
      probes?: GateProbes,
    ): ContentProbeResult {
      return inspect(doc, pageType, probes);
    },
  };
}

function signal(
  id: string,
  confidence: GateSelectorSignal['confidence'],
  ...selectors: string[]
): GateSelectorSignal {
  return { id, confidence, selectors };
}

const GATE_PROMO = [
  signal('common-app-promo', 'medium', '[class*="open-app"]', '[class*="app-download"]'),
];
const GATE_PAYWALL = [
  signal(
    'paywall-container',
    'medium',
    '.paywall',
    '[class*="paywall"]',
    '[class*="pay-wall"]',
    '.vip-limit',
  ),
];
const GATE_GEO = [
  signal(
    'geo-container',
    'medium',
    '.region-limit',
    '[class*="geo-restrict"]',
    '[class*="region-restrict"]',
  ),
];

const ZHIHU_GATE: GateProfile = {
  siteId: 'zhihu',
  loginSignals: [
    signal('sign-flow-modal', 'high', '.signFlowModal'),
    signal('sign-flow-container', 'medium', '.signFlow-container'),
    signal('modal-backdrop', 'low', '.Modal-backdrop'),
  ],
  captchaSignals: [
    signal('geetest', 'high', '.geetest_panel', '.geetest_panelBox'),
    signal('captcha-generic', 'medium', '[class*="captcha"]'),
  ],
  riskSignals: [
    signal('risk-container', 'medium', '[class*="risk-control"]', '.ErrorPage', '.error-page'),
  ],
  paywallSignals: GATE_PAYWALL,
  geoSignals: GATE_GEO,
  appPromoSignals: [
    signal('open-in-app', 'high', '.OpenInAppButton', '.AppDownloadButton', '.open-in-app'),
    ...GATE_PROMO,
  ],
  restrictedRoutes: [/^\/signin(\/|$)/i, /^\/login(\/|$)/i],
  loginContainers: ['.signFlowModal', '.signFlow-container'],
  softGateCloseSelectors: ['.Modal-closeButton', '.Modal-close', '.signFlow-close'],
  loginTriggerSelectors: ['.Login-button', '.signin', '[class*="login"]'],
  contentProbe: probeFor(
    (url) => {
      const path = url.pathname;
      if (/^\/(signin|login)(\/|$)/i.test(path)) {
        return 'login';
      }
      if (path === '/hot' || path === '/follow') return 'feed';
      if (/^\/p\//.test(path) || /^\/question\//.test(path)) {
        return 'article';
      }
      if (/^\/search/.test(path)) {
        return 'feed';
      }
      if (path === '/') {
        return 'feed';
      }
      return 'other';
    },
    (doc, pageType, probes) => {
      switch (pageType) {
        case 'login':
          return emptyOnLoginRoute('zhihu');
        case 'article':
          return combineProbes([
            probeText(
              doc,
              { selectors: ['.RichText', '.Post-RichText', 'article'], minLength: 80 },
              'zhihu-article',
              probes,
            ),
            probeImages(
              doc,
              { selectors: ['.RichText img', '.Post-RichText img'], minLoaded: 1 },
              'zhihu-article',
              probes,
            ),
          ]);
        case 'feed':
          return combineProbes([
            probeCards(
              doc,
              {
                selectors: ['.TopstoryItem', '.SearchResult-Card', '.Card', '.HotItem'],
                minText: 20,
                minCards: 2,
              },
              'zhihu-feed',
              probes,
            ),
          ]);
        default:
          return unknownContent('zhihu');
      }
    },
  ),
};

const XIAOHONGSHU_GATE: GateProfile = {
  siteId: 'xiaohongshu',
  loginSignals: [
    signal('login-container', 'high', '.login-container'),
    signal('login-modal', 'high', '.login-modal'),
    signal('login-mask', 'low', '.login-mask', '.reds-mask'),
  ],
  captchaSignals: [
    signal('captcha-container', 'high', '#redcaptcha', '.redcaptcha'),
    signal('captcha-widget', 'medium', '.captcha-widget', '[class*="captcha"]'),
  ],
  riskSignals: [
    signal('access-modal', 'high', '.access-modal', '.access-container'),
    signal('access-limit', 'medium', '[class*="access-limit"]', '[class*="risk-control"]'),
  ],
  paywallSignals: GATE_PAYWALL,
  geoSignals: GATE_GEO,
  appPromoSignals: [
    signal(
      'open-app',
      'high',
      '.download-app',
      '.open-app',
      '.download-btn',
      '[class*="download-app"]',
      '[class*="open-app"]',
    ),
  ],
  restrictedRoutes: [/^\/login(\/|$)/i, /^\/website-login/i],
  loginContainers: ['.login-container', '.login-modal'],
  softGateCloseSelectors: [
    '.close-button',
    '.button.close',
    '.icon-btn-wrapper',
    '.reds-popup-close',
  ],
  loginTriggerSelectors: [
    '#login-btn',
    '.login-btn',
    '.to-login',
    '.comments-login',
    '.login-container .login-btn',
  ],
  contentProbe: probeFor(
    (url) => {
      const path = url.pathname;
      if (/^\/(login|website-login)/i.test(path)) {
        return 'login';
      }
      if (/^\/explore\/[^/]+/.test(path) || /^\/discovery\/item\//.test(path)) {
        return 'note';
      }
      if (/^\/user\/profile/.test(path) || /^\/user\//.test(path)) {
        return 'profile';
      }
      if (/^\/(?:explore|search_result)\/?$/.test(path) || path === '/') {
        return 'feed';
      }
      return 'other';
    },
    (doc, pageType, probes) => {
      switch (pageType) {
        case 'login':
          return emptyOnLoginRoute('xiaohongshu');
        case 'note':
          return combineProbes([
            probeText(
              doc,
              {
                selectors: [
                  '.note-content',
                  '.note-text',
                  '.note-detail .desc',
                  '.note-scroller .desc',
                ],
                minLength: 20,
              },
              'xhs-note',
              probes,
            ),
            probeImages(
              doc,
              {
                selectors: ['.note-slider img', '.media-container img', '.note-detail img'],
                minLoaded: 1,
              },
              'xhs-note',
              probes,
            ),
          ]);
        case 'feed':
        case 'profile':
          return combineProbes([
            probeCards(
              doc,
              {
                selectors: ['.note-item', '.feeds-page .note-item', '.note-cover'],
                minText: 10,
                minCards: 2,
              },
              'xhs-feed',
              probes,
            ),
          ]);
        default:
          return unknownContent('xiaohongshu');
      }
    },
  ),
};

const LOCALE_PREFIX =
  /^\/(?:zh|en|ja|ko|th|vi|es|fr|de|pt|ru|id|ms|ar|it|tr|nl|pl)(?:-[a-z]{2})?(?=\/|$)/i;

/** RedNote serves localized routes such as `/zh` and `/zh/discovery/item/<id>`. */
function stripLocalePrefix(path: string): string {
  const stripped = path.replace(LOCALE_PREFIX, '');
  return stripped.startsWith('/') ? stripped : `/${stripped}`;
}

/* RedNote mirrors the note UI but owns its container, route and promo signals. */
const REDNOTE_GATE: GateProfile = {
  siteId: 'rednote',
  loginSignals: [
    signal('xhs-login-modal', 'high', '.xhs-login-modal'),
    signal('login-modal', 'high', '.login-modal'),
    signal('login-container', 'high', '.login-container'),
    signal('xhs-login-card', 'high', '.xhs-login-card'),
    signal('login-mask', 'low', '.xhs-login-backdrop', '.login-mask', '.reds-mask'),
  ],
  captchaSignals: [
    signal('redcaptcha', 'high', '#redcaptcha', '.redcaptcha'),
    signal('captcha-widget', 'medium', '.captcha-widget', '[class*="captcha"]'),
  ],
  riskSignals: [
    signal('access-modal', 'high', '.access-modal', '.access-container'),
    signal('access-limit', 'medium', '[class*="access-limit"]', '[class*="risk-control"]'),
  ],
  paywallSignals: GATE_PAYWALL,
  geoSignals: GATE_GEO,
  appPromoSignals: [
    signal(
      'open-app-btn',
      'high',
      '.open-app-btn',
      '.open-app',
      '.download-app',
      '[class*="open-app"]',
    ),
  ],
  restrictedRoutes: [/^\/login(\/|$)/i, /^\/website-login/i],
  loginContainers: ['.xhs-login-modal', '.login-container', '.login-modal'],
  loginBackdrops: ['.xhs-login-backdrop', '.login-mask'],
  scrollLockClasses: ['reds-lock-scroll'],
  softGateCloseSelectors: [
    '.close-button',
    '.button.close',
    '.icon-btn-wrapper',
    '.reds-popup-close',
    '.xhs-login-close',
  ],
  loginTriggerSelectors: [
    '#login-btn',
    '.login-btn',
    '.to-login',
    '.comments-login',
    '.xhs-sidebar-login-link',
  ],
  contentProbe: probeFor(
    (url) => {
      const path = stripLocalePrefix(url.pathname);
      if (/^\/(login|website-login)/i.test(path)) {
        return 'login';
      }
      if (/^\/explore\/[^/]+/.test(path) || /^\/discovery\/item\//.test(path)) {
        return 'note';
      }
      if (/^\/user\//.test(path)) {
        return 'profile';
      }
      if (/^\/(?:explore|search_result)\/?$/.test(path) || path === '/') {
        return 'feed';
      }
      return 'other';
    },
    (doc, pageType, probes) => {
      switch (pageType) {
        case 'login':
          return emptyOnLoginRoute('rednote');
        case 'note':
          return combineProbes([
            probeText(
              doc,
              { selectors: ['.note-content', '.note-text', '.note-detail .desc'], minLength: 20 },
              'rednote-note',
              probes,
            ),
            probeImages(
              doc,
              {
                selectors: ['.note-slider img', '.media-container img', '.note-detail img'],
                minLoaded: 1,
              },
              'rednote-note',
              probes,
            ),
          ]);
        case 'feed':
        case 'profile':
          return combineProbes([
            probeCards(
              doc,
              {
                selectors: ['.note-item', '.feeds-page .note-item', '.note-cover'],
                minText: 10,
                minCards: 2,
              },
              'rednote-feed',
              probes,
            ),
          ]);
        default:
          return unknownContent('rednote');
      }
    },
  ),
};

const DOUYIN_GATE: GateProfile = {
  siteId: 'douyin',
  // Keep empty portal mounts inert after dismissal. A blocking child takes
  // precedence over any nested dialog classified as a soft login.
  blockingLoginSignals: [signal('full-login-panel', 'high', '[id^="login-full-panel-"] > *')],
  loginSignals: [
    signal('login-panel', 'high', '#login-panel', '[class*="login-panel"]'),
    signal('login-mask', 'low', '.login-mask'),
  ],
  captchaSignals: [
    signal('captcha-container', 'high', '#captcha_container', '.captcha_verify_container'),
    signal('captcha-generic', 'medium', '[class*="captcha"]'),
  ],
  riskSignals: [
    signal('risk-container', 'medium', '[class*="risk-control"]', '[class*="access-limit"]'),
  ],
  paywallSignals: GATE_PAYWALL,
  geoSignals: GATE_GEO,
  appPromoSignals: [
    signal('open-app', 'medium', '[data-e2e="open-app"]', '.open-app-btn', '[class*="open-app"]'),
  ],
  restrictedRoutes: [/^\/login(\/|$)/i, /^\/passport\//i],
  loginContainers: [
    '#login-panel',
    '[class*="login-panel"]:not(button,[role="button"],[class*="login-panel-close"])',
  ],
  softGateCloseSelectors: ['.login-panel-close', '[class*="close-btn"]', '[data-e2e="close"]'],
  loginTriggerSelectors: ['#login-panel .login-btn', '.login-btn', '[class*="login"]'],
  contentProbe: probeFor(
    (url) => {
      const page = classifyPageRoute('douyin', url).pageType;
      return page === 'home'
        ? 'feed'
        : page === 'player'
          ? 'video'
          : page === 'detail'
            ? 'note'
            : page;
    },
    (doc, page, probes) => {
      const cards = (selector: string, label: string, minCards: number) =>
        probeCards(doc, { selectors: [selector], minText: 4, minCards }, label, probes);
      const text = (selector: string, label: string, minLength: number) =>
        probeText(doc, { selectors: [selector], minLength }, label, probes);
      switch (page) {
        case 'login':
          return emptyOnLoginRoute('douyin');
        case 'search':
          return combineProbes([cards(DY_SEARCH, 'douyin-search', 2)]);
        case 'profile': {
          const works = cards(WORKS, 'douyin-works', 1);
          const author = text(DY_AUTHOR, 'douyin-author', 1);
          // An author without any works is still public information. It is
          // insufficient evidence for a rendered list or a dismissible wall.
          const result = combineProbes([works, author]);
          if (works.availability !== 'ready' && result.availability === 'ready') {
            result.availability = 'partial';
            result.confidence = 'medium';
          }
          return result;
        }
        case 'note':
          return combineProbes([
            text(DY_BODY, 'douyin-note', 10),
            probeImages(
              doc,
              { selectors: [':is(' + DY_NOTE + ') img'], minLoaded: 1 },
              'douyin-note',
              probes,
            ),
          ]);
        case 'live':
          return combineProbes([
            probeVideo(
              doc,
              { selectors: ['[data-e2e="living-container"] video,[data-e2e="live-player"] video'] },
              'douyin-live',
              probes,
            ),
          ]);
        case 'feed':
          return combineProbes([
            probeVideo(doc, { selectors: [DY_FEED] }, 'douyin-feed', probes),
            cards('.discover-video-card-item', 'douyin-feed', 2),
            text('[data-e2e="feed-active-video"] [data-e2e="video-desc"]', 'douyin-feed', 10),
          ]);
        case 'video':
          return combineProbes([
            probeVideo(doc, { selectors: [DOUYIN_PLAYBACK_VIDEO] }, 'douyin-video', probes),
            text(DY_BODY, 'douyin-video', 10),
          ]);
        default:
          return unknownContent('douyin');
      }
    },
  ),
};

const BILIBILI_GATE: GateProfile = {
  siteId: 'bilibili',
  loginSignals: [
    signal('mini-login', 'high', '.bili-mini-login'),
    signal('login-panel', 'medium', '.login-panel', '.login-panel-popover'),
    signal('mini-mask', 'low', '.bili-mini-mask'),
  ],
  captchaSignals: [
    signal('geetest', 'high', '.geetest_panel', '.geetest_panelBox'),
    signal('captcha-generic', 'medium', '.bili-captcha', '[class*="captcha"]'),
  ],
  riskSignals: [signal('risk-container', 'medium', '.error-container', '[class*="risk-control"]')],
  paywallSignals: [
    signal('paywall-container', 'medium', '.paywall', '[class*="paywall"]', '.vip-limit'),
  ],
  geoSignals: GATE_GEO,
  appPromoSignals: [signal('open-app', 'medium', '.openapp-btn', '.download-app', '.bili-openapp')],
  restrictedRoutes: [/^\/login(\/|$)/i],
  loginContainers: ['.bili-mini-login', '.login-panel'],
  softGateCloseSelectors: ['.bili-mini-close', '.close', '[class*="close-btn"]'],
  loginTriggerSelectors: ['.header-login-entry', '.login-btn', '[class*="login"]'],
  contentProbe: probeFor(
    (url) => {
      const path = url.pathname;
      if (/^\/login(\/|$)/i.test(path)) {
        return 'login';
      }
      if (/^\/video\//.test(path)) {
        return 'video';
      }
      if (/^\/read\//.test(path)) {
        return 'article';
      }
      if (/^\/search/.test(path)) {
        return 'feed';
      }
      if (url.hostname === 'search.bilibili.com') return 'search';
      if (url.hostname === 't.bilibili.com') return 'feed';
      if (/^\/space\//.test(path)) {
        return 'profile';
      }
      if (path === '/' || path === '/index.html') {
        return 'feed';
      }
      return 'other';
    },
    (doc, pageType, probes) => {
      switch (pageType) {
        case 'login':
          return emptyOnLoginRoute('bilibili');
        case 'search':
          return combineProbes([
            probeCards(
              doc,
              {
                selectors: ['.bili-video-card', '.b-video-card', '.video-item'],
                minText: 4,
                minCards: 2,
              },
              'bilibili-search',
              probes,
            ),
          ]);
        case 'video':
          return combineProbes([
            probeVideo(
              doc,
              { selectors: ['#bilibili-player video', '.bpx-player-container video', 'video'] },
              'bilibili-video',
              probes,
            ),
            probeText(
              doc,
              { selectors: ['h1.video-title', '.video-title'], minLength: 4 },
              'bilibili-video',
              probes,
            ),
          ]);
        case 'article':
          return combineProbes([
            probeText(
              doc,
              { selectors: ['.article-content'], minLength: 60 },
              'bilibili-article',
              probes,
            ),
            probeImages(
              doc,
              { selectors: ['.article-content img'], minLoaded: 1 },
              'bilibili-article',
              probes,
            ),
          ]);
        case 'feed':
        case 'profile':
          return combineProbes([
            probeCards(
              doc,
              {
                selectors: [
                  '.bili-video-card',
                  '.bili-video-card__wrap',
                  '.video-card',
                  '.bili-dyn-item',
                ],
                minText: 4,
                minCards: 3,
              },
              'bilibili-feed',
              probes,
            ),
          ]);
        default:
          return unknownContent('bilibili');
      }
    },
  ),
};

const WEIBO_GATE: GateProfile = {
  siteId: 'weibo',
  loginSignals: [
    signal('login-form', 'high', '#pl_login_form'),
    signal('login-popup', 'high', '.login-popup'),
    signal('login-layer', 'medium', '.layer_login', '[class*="loginLayer"]'),
  ],
  captchaSignals: [
    signal('geetest', 'high', '.geetest_panel', '.geetest_panelBox'),
    signal('captcha-generic', 'medium', '.captcha', '[class*="captcha"]'),
  ],
  riskSignals: [signal('risk-container', 'medium', '.error-page', '[class*="risk-control"]')],
  paywallSignals: GATE_PAYWALL,
  geoSignals: GATE_GEO,
  appPromoSignals: [
    signal('open-app', 'medium', '.openapp', '.app-download', '[class*="openapp"]'),
  ],
  restrictedRoutes: [/^\/login(\/|$)/i, /^\/newlogin(\/|$)/i, /^\/signup(\/|$)/i],
  loginContainers: ['#pl_login_form', '.login-popup', '.layer_login'],
  softGateCloseSelectors: ['.close', '.W_close', '.icon-close', '[class*="close"]'],
  loginTriggerSelectors: ['#login', '.login-btn', '[class*="login"]'],
  contentProbe: probeFor(
    (url) => {
      const path = url.pathname;
      if (/^\/(login|newlogin|signup)(\/|$)/i.test(path)) {
        return 'login';
      }
      if (url.hostname === 's.weibo.com' || path === '/hot') return 'feed';
      if (/^\/detail\//.test(path) || /^\/\d+\//.test(path)) {
        return 'post';
      }
      if (/^\/search/.test(path)) {
        return 'feed';
      }
      if (/^\/u\//.test(path) || /^\/profile/.test(path)) {
        return 'profile';
      }
      if (path === '/') {
        return 'feed';
      }
      return 'other';
    },
    (doc, pageType, probes) => {
      switch (pageType) {
        case 'login':
          return emptyOnLoginRoute('weibo');
        case 'post':
          return combineProbes([
            probeText(
              doc,
              { selectors: ['.WB_text', '.detail_wbtext'], minLength: 20 },
              'weibo-post',
              probes,
            ),
            probeImages(
              doc,
              { selectors: ['.WB_media_wrap img', '.woo-picture-img'], minLoaded: 1 },
              'weibo-post',
              probes,
            ),
          ]);
        case 'feed':
        case 'profile':
          return combineProbes([
            probeCards(
              doc,
              {
                selectors: ['.Feed .card-wrap', '[action-type="feed_list_item"]', '.card-wrap'],
                minText: 10,
                minCards: 2,
              },
              'weibo-feed',
              probes,
            ),
          ]);
        default:
          return unknownContent('weibo');
      }
    },
  ),
};

export const GATE_PROFILES: Readonly<Record<Exclude<SiteId, SocialSiteId>, GateProfile>> =
  Object.freeze({
    zhihu: ZHIHU_GATE,
    xiaohongshu: XIAOHONGSHU_GATE,
    douyin: DOUYIN_GATE,
    bilibili: BILIBILI_GATE,
    weibo: WEIBO_GATE,
    rednote: REDNOTE_GATE,
  });
