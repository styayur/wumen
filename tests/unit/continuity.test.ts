import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContinuity } from '@/core/continuity';
import { ObserverHub } from '@/core/observation';
import { resolvePageContext, type PageContext } from '@/core/page-context';
import { ResourceRegistry, ResourceScope, TaskScheduler } from '@/core/runtime';
import type { SiteId } from '@/shared/types';
import { allFeatures } from '../helpers';

const DOUYIN = 'https://www.douyin.com/video/123';
const ARTICLE = 'https://www.zhihu.com/question/456';
const SRC = 'https://cdn.example.test/video.mp4?redacted=example';
let scope: ResourceScope;
const visibleBox = {
  left: 0,
  top: 10,
  width: 200,
  height: 150,
  right: 200,
  bottom: 160,
} as DOMRect;

function visible(element: Element) {
  vi.spyOn(element, 'getClientRects').mockReturnValue([visibleBox] as unknown as DOMRectList);
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(visibleBox);
}

function setup(siteId: SiteId = 'douyin', url = DOUYIN, enabled = true) {
  const state = { allow: true, login: false, protected: false, url, generation: 1 };
  const session = new Map<string, unknown>();
  const current = (): PageContext =>
    resolvePageContext(document, siteId, state.url, state.generation);
  const layer = createContinuity(
    {
      document,
      getUrl: () => state.url,
      runtime: {
        scope,
        session,
        scheduler: new TaskScheduler(),
        getContext: current,
        hub: ObserverHub.forDocument(document),
        isUserInitiated: () => state.login,
        allows: () => state.allow,
        protects: () => state.protected,
      },
    },
    allFeatures({ continuity: enabled }),
  );
  layer?.start();
  return { layer, state, session };
}

function mount(replace?: HTMLVideoElement, source = SRC, time = 0) {
  const video = document.createElement('video');
  Object.defineProperties(video, {
    currentSrc: { configurable: true, value: source },
    duration: { configurable: true, value: 100 },
    readyState: { configurable: true, value: 4 },
    paused: { configurable: true, writable: true, value: false },
    seekable: { configurable: true, value: { length: 1, start: () => 0, end: () => 100 } },
  });
  video.currentTime = time;
  visible(video);
  if (replace) replace.replaceWith(video);
  else document.querySelector('main div')!.append(video);
  vi.spyOn(video, 'play').mockResolvedValue();
  vi.spyOn(video, 'pause').mockImplementation(() =>
    Object.defineProperty(video, 'paused', { value: true }),
  );
  return video;
}

function sourceVideo() {
  const video = mount(undefined, SRC, 32);
  video.muted = true;
  video.volume = 0.3;
  video.playbackRate = 1.75;
  return video;
}

function article() {
  document.body.innerHTML = '<main><article class="RichText"><p>Loaded answer</p></article></main>';
  const content = document.querySelector('article')!;
  visible(content);
  return content;
}

const emit = (target: EventTarget, type: string) => target.dispatchEvent(new Event(type));

beforeEach(() => {
  vi.useFakeTimers();
  scope = new ResourceScope(new ResourceRegistry());
  document.body.innerHTML = '<main><div class="xgplayer"></div></main>';
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
});
afterEach(() => {
  scope.dispose();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('route-scoped continuity', () => {
  it('registers nothing when disabled or outside a supported public page', () => {
    expect(setup('douyin', DOUYIN, false).layer).toBeNull();
    expect(setup('douyin', 'https://www.douyin.com/live/12').layer).toBeNull();
    expect(setup('douyin', 'https://www.douyin.com/login').layer).toBeNull();
    expect(setup('youtube', 'https://www.youtube.com/settings').layer).toBeNull();
    expect(setup('threads', 'https://www.threads.com/').layer).toBeNull();
    expect(scope.registry.snapshot().listener).toBe(0);
  });

  it.each([
    ['douyin', DOUYIN, '<div class="xgplayer"></div>'],
    ['bilibili', 'https://www.bilibili.com/video/BV1', '<div id="bilibili-player"></div>'],
    ['tiktok', 'https://www.tiktok.com/@example/video/123', '<div></div>'],
    [
      'youtube',
      'https://www.youtube.com/watch?v=test',
      '<ytd-watch-flexy><div id="movie_player"></div></ytd-watch-flexy>',
    ],
  ] as const)(
    'repairs a single %s remount without starting playback or storing history',
    (id, url, markup) => {
      document.querySelector('main')!.innerHTML = markup;
      const original = sourceVideo();
      const { layer, session } = setup(id, url);
      expect(layer).not.toBeNull();
      const replacement = mount(original);
      replacement.pause();
      emit(replacement, 'loadeddata');
      expect(replacement).toMatchObject({
        currentTime: 32,
        muted: true,
        volume: 0.3,
        playbackRate: 1.75,
      });
      expect(replacement.play).not.toHaveBeenCalled();
      replacement.currentTime = 0;
      replacement.playbackRate = 1;
      emit(replacement, 'canplay');
      layer?.refresh?.();
      expect(replacement.currentTime).toBe(0);
      expect(replacement.playbackRate).toBe(1);
      expect(session.size).toBe(0);
      layer?.dispose();
      expect(scope.registry.snapshot()).toMatchObject({
        listener: 0,
        timer: 0,
        task: 0,
        observer: 0,
      });
    },
  );

  it('respects a more recent position, quieter volume and native rate', () => {
    const original = sourceVideo();
    setup();
    original.currentTime = 57;
    emit(original, 'seeked');
    const next = mount(original);
    next.playbackRate = 2;
    next.volume = 0.1;
    emit(next, 'loadeddata');
    expect(next).toMatchObject({ currentTime: 57, volume: 0.1, playbackRate: 2 });
  });

  it('never increases volume, unmutes, seeks outside ranges or overrides a native resume', () => {
    const original = sourceVideo();
    original.muted = false;
    setup();
    const next = mount(original);
    next.muted = true;
    next.volume = 0.2;
    Object.defineProperty(next, 'seekable', { value: { length: 0 } });
    emit(next, 'loadeddata');
    expect(next).toMatchObject({ currentTime: 0, muted: true, volume: 0.2 });
    const further = mount(next, SRC, 18);
    emit(further, 'canplay');
    expect(further).toMatchObject({ currentTime: 18, muted: false, volume: 1, playbackRate: 1 });
  });

  it.each([
    'different media',
    'two players',
    'login',
    'gate',
    'protected',
    'route',
    'generation',
    'late',
    'key',
    'fullscreen',
    'detached',
    'ad',
    'invisible',
    'live',
    'paused runtime',
  ] as const)('rejects a handoff under %s', (reason) => {
    const original = sourceVideo();
    const { layer, state } = setup();
    if (reason === 'two players') mount();
    if (reason === 'login') state.login = true;
    if (reason === 'gate') state.allow = false;
    if (reason === 'protected') state.protected = true;
    if (reason === 'route') state.url += '?p=2';
    if (reason === 'generation') state.generation++;
    if (reason === 'late') vi.advanceTimersByTime(2100);
    if (reason === 'key') emit(document, 'keydown');
    if (reason === 'fullscreen') emit(document, 'fullscreenchange');
    if (reason === 'paused runtime') scope.dispose();
    const next = mount(original, reason === 'different media' ? 'blob:other' : SRC);
    if (reason === 'detached') next.remove();
    if (reason === 'ad') next.parentElement!.classList.add('ad-showing');
    if (reason === 'invisible') next.parentElement!.style.opacity = '0';
    if (reason === 'live') Object.defineProperty(next, 'duration', { value: Infinity });
    emit(next, 'canplay');
    layer?.refresh?.();
    expect(next).toMatchObject({ currentTime: 0, muted: false, volume: 1, playbackRate: 1 });
    expect(next.play).not.toHaveBeenCalled();
  });

  it('keeps ownership bounded across 100 node swaps including missing media events', () => {
    let video = sourceVideo();
    const { layer } = setup();
    const listeners = scope.registry.snapshot().listener;
    for (let i = 0; i < 100; i++) {
      video = mount(video);
      layer?.refresh?.();
      expect(video.currentTime).toBe(32);
      emit(video, 'timeupdate');
    }
    expect(scope.registry.snapshot()).toMatchObject({ listener: listeners, task: 0 });
  });
});

describe('native popup dismissal', () => {
  it('tries only once for a directly interrupted playing node even when play is rejected', async () => {
    const video = sourceVideo();
    vi.mocked(video.play).mockRejectedValue(new Error('native playback policy'));
    const { layer } = setup();
    const after = layer?.beforeSoftDismiss?.();
    video.pause();
    after?.();
    await vi.advanceTimersByTimeAsync(5000);
    expect(video.play).toHaveBeenCalledTimes(1);
    expect(scope.registry.snapshot().task).toBe(0);
  });

  it.each([
    'paused before',
    'paused after',
    'input before',
    'input after',
    'form',
    'site seek',
    'sign-in',
    'changed player',
    'hidden',
    'dispose',
  ] as const)('does not resume on %s', async (reason) => {
    const video = sourceVideo();
    const { layer, state } = setup();
    if (reason === 'paused before') video.pause();
    if (reason === 'input before') emit(document, 'pointerdown');
    const after = layer?.beforeSoftDismiss?.();
    if (reason !== 'paused after') video.pause();
    after?.();
    if (reason === 'paused after') video.pause();
    if (reason === 'input after') emit(document, 'keydown');
    if (reason === 'form') {
      const field = document.createElement('input');
      field.type = 'password';
      document.body.append(field);
      visible(field);
    }
    if (reason === 'site seek') video.currentTime++;
    if (reason === 'sign-in') state.login = true;
    if (reason === 'changed player') mount(video);
    if (reason === 'hidden') vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    if (reason === 'dispose') layer?.dispose();
    await vi.advanceTimersByTimeAsync(1000);
    expect(video.play).not.toHaveBeenCalled();
  });
});

describe('reading continuity', () => {
  beforeEach(() => {
    article();
    const root = document.documentElement;
    Object.defineProperty(document, 'scrollingElement', { configurable: true, value: root });
    vi.spyOn(root, 'clientHeight', 'get').mockReturnValue(500);
    vi.spyOn(root, 'scrollHeight', 'get').mockReturnValue(2000);
    root.scrollTop = 800;
  });

  afterEach(() => {
    document.documentElement.scrollTop = 0;
    Reflect.deleteProperty(document, 'scrollingElement');
  });

  it('restores a lost reading position after a two-step article remount', async () => {
    const { layer } = setup('zhihu', ARTICLE);
    document.querySelector('article')!.remove();
    document.documentElement.scrollTop = 0;
    emit(document, 'scroll');
    layer?.refresh?.();
    await vi.advanceTimersByTimeAsync(150);
    article();
    layer?.refresh?.();
    await vi.advanceTimersByTimeAsync(40);
    expect(document.documentElement.scrollTop).toBe(800);
  });

  it('tracks the answer even when the question heading survives a remount', async () => {
    document
      .querySelector('main')!
      .insertAdjacentHTML('afterbegin', '<h1 class="QuestionHeader-title">Question</h1>');
    const { layer } = setup('zhihu', ARTICLE);
    const previous = document.querySelector('article')!;
    const answer = previous.cloneNode(true) as Element;
    visible(answer);
    previous.replaceWith(answer);
    document.documentElement.scrollTop = 0;
    layer?.refresh?.();
    await vi.advanceTimersByTimeAsync(40);
    expect(document.documentElement.scrollTop).toBe(800);
  });

  it('recovers when closing a native prompt synchronously resets scrolling', async () => {
    const { layer } = setup('zhihu', ARTICLE);
    const after = layer?.beforeSoftDismiss?.();
    document.documentElement.scrollTop = 0;
    after?.();
    await vi.advanceTimersByTimeAsync(300);
    expect(document.documentElement.scrollTop).toBe(800);
  });

  it.each([
    'new scroll',
    'keyboard',
    'route',
    'login',
    'protected',
    'missing content',
    'pause',
    'new selection',
  ] as const)('leaves a %s alone while awaiting the next frame', async (reason) => {
    const { layer, state } = setup('zhihu', ARTICLE);
    const next = article();
    document.documentElement.scrollTop = 0;
    layer?.refresh?.();
    if (reason === 'new scroll') document.documentElement.scrollTop = 250;
    if (reason === 'keyboard') emit(document, 'keydown');
    if (reason === 'route') state.url += '?changed';
    if (reason === 'login') state.login = true;
    if (reason === 'protected') state.protected = true;
    if (reason === 'missing content') next.remove();
    if (reason === 'pause') layer?.dispose();
    if (reason === 'new selection') document.getSelection()?.selectAllChildren(next);
    await vi.advanceTimersByTimeAsync(40);
    expect(document.documentElement.scrollTop).toBe(reason === 'new scroll' ? 250 : 0);
    document.getSelection()?.removeAllRanges();
  });
});
