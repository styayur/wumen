import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDouyinPlayerPreferences } from '@/adapters/douyin/player-preferences';
import { ObserverHub } from '@/core/observation';
import { resolvePageContext } from '@/core/page-context';
import { ResourceRegistry, ResourceScope, TaskScheduler } from '@/core/runtime';
import { allFeatures } from '../helpers';

const url = 'https://www.douyin.com/jingxuan?modal_id=1';
let scope: ResourceScope;
const template =
  '<div class="xgplayer"><video src="a.mp4"></video><button data-e2e="danmaku-switch" aria-checked="true"></button></div>';

function setup(route = url) {
  const gate = { allow: true, login: false };
  const toggle = document.querySelector('button')!;
  const clicked = vi.fn();
  toggle.addEventListener('click', clicked);
  const prefs = createDouyinPlayerPreferences(
    {
      document,
      getUrl: () => route,
      runtime: {
        scope,
        session: new Map(),
        hub: ObserverHub.forDocument(document),
        scheduler: new TaskScheduler(),
        allows: () => gate.allow,
        isUserInitiated: () => gate.login,
        getContext: () => resolvePageContext(document, 'douyin', route, 1),
      },
    },
    allFeatures(),
  );
  prefs.start();
  return { prefs, clicked, toggle, gate };
}

describe('Douyin native player lifecycle', () => {
  beforeEach(() => {
    scope = new ResourceScope(new ResourceRegistry());
    vi.useFakeTimers();
    document.body.innerHTML = template;
  });

  afterEach(() => {
    scope.dispose();
    vi.useRealTimers();
  });

  it('keeps listener ownership bounded while the feed replaces media in place', async () => {
    const { prefs } = setup();
    const initial = scope.registry.snapshot().listener;
    for (let i = 0; i < 80; i++) {
      document.body.innerHTML = template;
      await vi.advanceTimersByTimeAsync(300);
    }
    expect(scope.registry.snapshot().listener).toBe(initial);
    prefs.dispose();
    expect(scope.registry.snapshot()).toMatchObject({
      listener: 0,
      task: 0,
      subscription: 0,
      timer: 0,
    });
  });

  it.each(['blocked', 'login', 'disabled', 'inert', 'new-player'] as const)(
    'does not click an ignored toggle again during a %s transition',
    (transition) => {
      const { clicked, gate, toggle } = setup();
      expect(clicked).toHaveBeenCalledTimes(1);
      if (transition === 'blocked') gate.allow = false;
      if (transition === 'login') gate.login = true;
      if (transition === 'disabled') toggle.disabled = true;
      if (transition === 'inert') toggle.parentElement!.setAttribute('inert', '');
      if (transition === 'new-player') document.querySelector('video')!.src = 'other.mp4';
      // The media or gate may change just before the queued verification runs.
      vi.advanceTimersByTime(600);
      expect(clicked).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['/user/public', '/search/results', '/live/123', '/note/42', '/unknown'])(
    'ignores background players outside a playback route on %s',
    (path) => {
      const { clicked, prefs } = setup('https://www.douyin.com' + path);
      expect(prefs.getDiagnostics?.()?.danmaku).toBe('blocked');
      expect(clicked).not.toHaveBeenCalled();
      expect(scope.registry.snapshot()).toMatchObject({ listener: 0, observer: 0, task: 0 });
    },
  );

  it('allows a dedicated player modal on an author page', () => {
    const { clicked } = setup('https://www.douyin.com/user/public?modal_id=123');
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('defers to the site when the active player presents competing toggles', () => {
    const button = document.querySelector('button')!;
    button.after(button.cloneNode(true));
    const { clicked, prefs } = setup();
    expect(prefs.getDiagnostics?.()?.danmaku).toBe('ambiguous');
    expect(clicked).not.toHaveBeenCalled();
  });

  it('never clicks a previously owned control inside a newly opened sign-in form', () => {
    const button = document.querySelector('button')!;
    button.addEventListener('click', () =>
      button.setAttribute('aria-checked', String(button.getAttribute('aria-checked') !== 'true')),
    );
    const { prefs, gate, clicked } = setup();
    expect(clicked).toHaveBeenCalledTimes(1);
    gate.login = true;
    gate.allow = false;
    const login = document.createElement('div');
    login.id = 'login-panel';
    document.body.append(login);
    login.append(button);
    prefs.refresh?.();
    prefs.dispose();
    expect(clicked).toHaveBeenCalledTimes(1);
  });
});
