import type { EnhancementEnvironment, SiteEnhancement } from '@/core/enhancement';
import { isElementRendered } from '@/core/gate-intelligence/content-verifier';
import { PRIVATE_ROUTE, RESTRICTED } from '@/core/native-controls';
import { planFor } from '@/core/page-context/capabilities';
import { requireSiteById } from '@/shared/sites';
import type { FeatureFlags, SiteId } from '@/shared/types';

// The page matrix admits routes. On a supported route a real, unambiguous
// playback surface is still required. Never infer identity from a card title.
const PLAYERS: Partial<Record<SiteId, string>> = {
  douyin:
    '[data-e2e="feed-active-video"],[data-e2e="player-container"],.modalPlayer.xgplayer,.basePlayerContainer,.xgplayer,.douyin-player',
  bilibili: '#bilibili-player,.bpx-player-container',
  youtube: 'ytd-watch-flexy #movie_player,ytd-reel-video-renderer[is-active]',
  tiktok: 'main',
};
const EXCLUDED =
  '[hidden],[inert],[aria-hidden="true"],[data-wumen-hidden],[data-wumen-gate-login],[data-wumen-gate-promo],[aria-busy="true"],.skeleton,.load-error,[data-e2e="load-error"]';
const NOT_PLAYER =
  EXCLUDED +
  ',header,aside,[data-e2e="feed-live"],[data-e2e="feed-video"],[data-e2e="living-container"],[data-e2e="live-player"],[data-e2e="feed-ad"],.ad-showing,.ytp-live,.bpx-player-ad';
const EDITING = 'input,textarea,select,form,[contenteditable]';
const BLOCKERS =
  'dialog[open],[role="dialog"],[aria-modal="true"],[data-sitekey],iframe[src*="captcha" i],input[type="password"],input[autocomplete="one-time-code"],[id^="login-full-panel-"] > *,#login-panel,.bili-mini-login,.signFlowModal,[data-wumen-restricted]:not([hidden]),.paywall,.vip-limit';
const MAX_HANDOFF_MS = 2_000;
const MAX_CLOSE_MS = 450;

interface Position {
  target: WeakRef<Element>;
  anchor: WeakRef<Element>;
  top: number;
}

function snapshot(video: HTMLVideoElement) {
  return {
    node: new WeakRef(video),
    source: video.currentSrc,
    time: video.currentTime,
    duration: video.duration,
    volume: video.volume,
    muted: video.muted,
    rate: video.playbackRate,
    userPaused: false,
    sampledAt: performance.now(),
  };
}

type Playback = ReturnType<typeof snapshot>;

function sameMedia(video: HTMLVideoElement, saved: Playback) {
  return video.currentSrc === saved.source && video.duration === saved.duration;
}

function canSeek(video: HTMLVideoElement, time: number) {
  const ranges = video.seekable;
  for (let i = 0; i < ranges.length; i++) {
    if (ranges.start(i) <= time && time < ranges.end(i)) return true;
  }
  return false;
}

// Only repair reset defaults. The site or a newer user choice may already
// have restored some properties. Never turn sound on or increase its level.
function handoff(video: HTMLVideoElement, saved: Playback) {
  try {
    if (saved.muted && !video.muted) video.muted = true;
    if (saved.volume < 1 && video.volume === 1) video.volume = saved.volume;
    if (
      video.playbackRate === 1 &&
      video.defaultPlaybackRate === 1 &&
      saved.rate >= 0.25 &&
      saved.rate <= 4 &&
      saved.rate !== 1
    )
      video.playbackRate = saved.rate;
    if (saved.time > 1 && saved.time < saved.duration - 1 && canSeek(video, saved.time))
      video.currentTime = saved.time;
  } catch {
    // A media backend can reject a seek or a rate. No polling or retry.
  }
}

/** One route, one position, one media snapshot. Nothing enters the settings,
 * diagnostics or even the document session shared by successive SPA routes. */
export function createContinuity(
  env: EnhancementEnvironment,
  features: FeatureFlags,
): SiteEnhancement | null {
  const { document: doc, runtime } = env;
  if (!runtime || !doc.defaultView || features.continuity !== true) return null;
  const view = doc.defaultView;
  const { siteId, pageType, generation } = runtime.getContext();
  const plan = planFor(requireSiteById(siteId), pageType);
  const url = env.getUrl();
  if (!plan.features.includes('continuity') || PRIVATE_ROUTE.test(new URL(url).pathname))
    return null;
  const player = plan.regions.includes('player') ? PLAYERS[siteId] : undefined;
  const read = siteId === 'douyin' || !player;

  const scope = runtime.scope.child();
  const { scheduler, getContext, allows, protects } = runtime;
  let started = false;
  let interaction = 0;
  let lastInput = -Infinity;
  let media: Playback | undefined;
  let pauseTarget: WeakRef<HTMLVideoElement> | undefined;
  let pausedReplacement: Playback | undefined;
  let position: Position | undefined;
  let missingSince: number | undefined;

  const active = () =>
    started &&
    !scope.disposed &&
    !doc.hidden &&
    !doc.fullscreenElement &&
    !doc.pictureInPictureElement &&
    !runtime.isDeparting?.() &&
    !runtime.isUserInitiated?.() &&
    getContext().generation === generation &&
    env.getUrl() === url;

  // Query the page for newly mounted protections only before a possible write.
  function safe(target: Element) {
    return (
      active() &&
      allows('player') &&
      !protects?.(target) &&
      target.isConnected &&
      !target.closest(EXCLUDED) &&
      isElementRendered(target) &&
      !doc.activeElement?.closest(EDITING) &&
      !RESTRICTED.test(doc.title) &&
      !Array.from(doc.querySelectorAll(BLOCKERS)).some(
        (el) => !el.closest(EXCLUDED) && el.getClientRects().length > 0,
      )
    );
  }

  function playable(video: HTMLVideoElement) {
    return (
      !!player &&
      video.isConnected &&
      !video.error &&
      !video.ended &&
      video.readyState >= 1 &&
      !video.mediaKeys &&
      !video.srcObject &&
      /^(?:blob:|https?:)/.test(video.currentSrc) &&
      Number.isFinite(video.duration) &&
      video.duration > 0 &&
      !!video.closest(player) &&
      !video.closest(NOT_PLAYER)
    );
  }

  // The native page can contain many preloaded nodes. Ambiguity is a veto,
  // including a second playing element outside the recognised player.
  function uniqueVideo() {
    const videos = doc.getElementsByTagName('video');
    if (!videos.length || videos.length > 24) return;
    let candidate: HTMLVideoElement | undefined;
    for (const video of videos) {
      if (!playable(video)) {
        if (!video.paused) return;
        continue;
      }
      if (candidate) return;
      candidate = video;
    }
    if (!candidate) return;
    const box = candidate.getBoundingClientRect();
    if (
      box.width > 0 &&
      box.height > 0 &&
      box.bottom > 0 &&
      box.right > 0 &&
      box.left < view.innerWidth &&
      box.top < view.innerHeight &&
      view.getComputedStyle(candidate).visibility === 'visible'
    )
      return candidate;
  }

  function reset(event?: Event) {
    const current = media?.node.deref();
    interaction++;
    lastInput = performance.now();
    media = position = missingSince = pauseTarget = pausedReplacement = undefined;
    if (!event?.isTrusted || !current || current.paused || doc.activeElement?.closest(EDITING))
      return;
    // Never consume shortcuts or infer a pause from typing elsewhere.
    if (
      (event.type === 'pointerdown' && event.target === current) ||
      (event.type === 'keydown' &&
        ['Space', 'KeyK', 'MediaPause', 'MediaPlayPause'].includes((event as KeyboardEvent).code))
    )
      pauseTarget = new WeakRef(current);
  }

  // pause() updates the property synchronously but queues a media event.
  // A site may detach the element in this very keydown, so the document
  // will never see that event. Check at the end of the same trusted key.
  function confirmShortcut(event: Event) {
    const video = pauseTarget?.deref();
    if (
      event.isTrusted &&
      video?.paused &&
      !video.ended &&
      active() &&
      performance.now() - lastInput < MAX_CLOSE_MS
    ) {
      media = snapshot(video);
      media.userPaused = true;
    }
  }

  function transfer(video: HTMLVideoElement, previous: Playback) {
    media = undefined;
    if (
      performance.now() - previous.sampledAt > MAX_HANDOFF_MS ||
      !sameMedia(video, previous) ||
      video.currentTime > 0.25 ||
      video.seeking ||
      uniqueVideo() !== video ||
      !safe(video)
    )
      return;
    handoff(video, previous);
    media = snapshot(video);
    if (previous.userPaused) {
      if (video.paused) pausedReplacement = media;
      else video.pause();
    }
  }

  function observeVideo(event: Event) {
    const video = event.target as HTMLVideoElement;
    if (video.localName !== 'video' || !active()) return;
    if (!playable(video)) {
      if (media?.node.deref() === video) media = undefined;
      return;
    }
    const previous = media;
    if (previous && !previous.node.deref()?.isConnected) {
      // Consume before writing. Media events and refreshes cannot replay it.
      transfer(video, previous);
      return;
    }
    if (previous?.node.deref() !== video && uniqueVideo() !== video) return;
    if (event.type === 'playing' && pausedReplacement) {
      const pending = pausedReplacement;
      pausedReplacement = undefined;
      if (
        pending.node.deref() === video &&
        performance.now() - pending.sampledAt <= MAX_CLOSE_MS &&
        sameMedia(video, pending) &&
        uniqueVideo() === video &&
        safe(video)
      )
        video.pause();
    }
    media = snapshot(video);
    media.userPaused =
      video.paused &&
      ((event.type === 'pause' &&
        pauseTarget?.deref() === video &&
        performance.now() - lastInput < MAX_CLOSE_MS) ||
        (previous?.node.deref() === video && previous.userPaused && sameMedia(video, previous)));
  }

  function readingAnchor() {
    const content = getContext().content;
    // A question heading can survive the replacement of the answer below it.
    if (siteId !== 'zhihu' || !content?.matches('.QuestionHeader-title')) return content;
    const previous = position?.anchor.deref();
    return previous?.isConnected ? previous : doc.querySelector('.RichText,.Post-RichText');
  }

  function rememberScroll(event?: Event) {
    if (!active()) return;
    const target = event && event.target !== doc ? (event.target as Element) : doc.scrollingElement;
    const anchor = readingAnchor();
    if (!target || !anchor || !anchor.isConnected || !target.contains(anchor)) return;
    if (target.scrollTop > 1) {
      position = {
        target: new WeakRef(target),
        anchor: new WeakRef(anchor),
        top: target.scrollTop,
      };
      missingSince = undefined;
    } else if (position?.anchor.deref()?.isConnected && position.target.deref() === target) {
      position = undefined;
    }
  }

  function restoreScroll(saved: Position) {
    const target = saved.target.deref();
    const anchor = readingAnchor();
    if (
      target &&
      anchor &&
      target.contains(anchor) &&
      anchor.hasChildNodes() &&
      safe(anchor) &&
      anchor.getClientRects().length &&
      doc.getSelection()?.isCollapsed !== false &&
      target.scrollTop === 0 &&
      target.scrollHeight - target.clientHeight >= saved.top
    )
      target.scrollTop = saved.top;
  }

  function refresh() {
    if (!active() || !allows('player')) {
      media = position = missingSince = pauseTarget = pausedReplacement = undefined;
      return;
    }
    if (media && !media.node.deref()?.isConnected) {
      const replacement = uniqueVideo();
      if (performance.now() - media.sampledAt > MAX_HANDOFF_MS) media = undefined;
      else if (replacement) transfer(replacement, media);
    }
    const saved = position;
    if (!saved || saved.anchor.deref()?.isConnected) return;
    missingSince ??= performance.now();
    if (performance.now() - missingSince > MAX_HANDOFF_MS) position = undefined;
    else if (readingAnchor()?.isConnected)
      scheduler.schedule(
        scope,
        'reading',
        () => {
          if (position !== saved) return;
          position = undefined;
          restoreScroll(saved);
        },
        0,
        view,
      );
  }

  return {
    start() {
      if (started || scope.disposed) return;
      started = true;
      for (const event of [
        'pointerdown',
        'wheel',
        'keydown',
        'visibilitychange',
        'fullscreenchange',
      ])
        scope.listen(doc, event, reset, true);
      if (player) {
        scope.listen(view, 'keydown', confirmShortcut);
        for (const type of [
          'playing',
          'loadeddata',
          'canplay',
          'timeupdate',
          'volumechange',
          'ratechange',
          'seeked',
          'pause',
          'ended',
        ])
          scope.listen(doc, type, observeVideo, true);
        // A synchronous SPA history commit can precede the DOM replacement.
        // Never seed a new route from the departing surface.
        const initial = generation === 1 && active() && uniqueVideo();
        if (initial) media = snapshot(initial);
      }
      if (read) {
        scope.listen(doc, 'scroll', rememberScroll, true);
        if (generation === 1) rememberScroll();
      }
    },
    refresh,
    beforeSoftDismiss() {
      if (!active() || performance.now() - lastInput < MAX_CLOSE_MS) return;
      const video = player && uniqueVideo();
      const playing =
        video && !video.paused && !video.seeking && video.readyState >= 2
          ? snapshot(video)
          : undefined;
      const scroll = position;
      if (!playing && !scroll) return;
      const epoch = interaction;
      const now = performance.now();
      return () => {
        // The close must have synchronously paused this exact, formerly
        // playing node. Every other pause, including a keyboard pause, wins.
        // A playing media clock can advance slightly during the native click.
        // From the instant it pauses, require the exact position to persist.
        const interruptedAt = video && playing && video.paused ? video.currentTime : undefined;
        const jumped = scroll && scroll.target.deref()?.scrollTop === 0;
        if (interruptedAt === undefined && !jumped) return;
        scheduler.schedule(
          scope,
          'dismiss',
          () => {
            if (interaction !== epoch || performance.now() - now > MAX_CLOSE_MS) return;
            if (jumped && scroll) restoreScroll(scroll);
            if (
              interruptedAt !== undefined &&
              video &&
              playing &&
              video.paused &&
              !video.seeking &&
              video.readyState >= 2 &&
              sameMedia(video, playing) &&
              interruptedAt >= playing.time &&
              interruptedAt - playing.time <= 0.25 &&
              video.currentTime === interruptedAt &&
              video.volume === playing.volume &&
              video.muted === playing.muted &&
              video.playbackRate === playing.rate &&
              uniqueVideo() === video &&
              safe(video)
            ) {
              try {
                void video.play().catch(() => {});
              } catch {
                // Native playback policies win. Never retry a rejected play.
              }
            }
          },
          160,
        );
      };
    },
    dispose() {
      scope.dispose();
      reset();
    },
  };
}
