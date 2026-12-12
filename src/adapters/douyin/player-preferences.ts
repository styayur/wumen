import type { EnhancementEnvironment, SiteEnhancement } from '@/core/enhancement';
import { ObserverHub } from '@/core/observation';
import { classifyPageRoute } from '@/core/page-context';
import { ResourceRegistry, ResourceScope, TaskScheduler } from '@/core/runtime';
import type { FeatureFlags, PlayerState } from '@/shared/types';

const IMMERSIVE_CONTAINER =
  '.xgplayer-immersive-switch-setting, .douyin-player-immersive-switch-setting';
const IMMERSIVE_SWITCH =
  '.xgplayer-immersive-switch-setting button.xg-switch, .douyin-player-immersive-switch-setting button.xg-switch, .douyin-player-immersive-switch-setting [role="switch"]';
const ACTIVE_PLAYER = '[data-e2e="feed-active-video"]';
const PLAYER = '.xgplayer, .douyin-player';
const NATIVE_DANMAKU =
  '[data-e2e="danmaku-container"] > div > div:first-child > span[tabindex="0"][aria-describedby][data-popupid]';
const DANMAKU_SWITCH =
  NATIVE_DANMAKU +
  ', [data-e2e="danmaku-switch"], [data-e2e="danmaku-setting-switch"], .danmaku-switch [role="switch"]';
const SWITCH = `${DANMAKU_SWITCH}, ${IMMERSIVE_SWITCH}`;
const LOGGED_OUT_DANMAKU =
  '.danmakuInputContainer, [data-e2e="danmaku-input"], [data-e2e="danmaku-send"]';
const HEADER = 'header, .header-ui';
const HEADER_ENTRY = 'button, a';
const HIDE_MARKER = 'data-wumen-player-hidden';
const NON_PLAYBACK = `${LOGGED_OUT_DANMAKU}, #login-panel, .login-mask, [class*="login-panel"], [data-e2e="live-player"], [data-e2e="feed-live"], [data-e2e="feed-video"], [${HIDE_MARKER}]`;
const UNAVAILABLE = ':disabled, [aria-disabled="true"], [hidden], [inert], [aria-hidden="true"]';
const SYNC_DEBOUNCE_MS = 250;
const CHOICE_WINDOW_MS = 800;
const SESSION_KEY = 'douyin:player-preferences';

type SwitchKind = 'danmaku' | 'immersive';

interface PlayerSession {
  choices: Map<SwitchKind, boolean>;
  initialized: WeakSet<Element>;
  attempts: WeakMap<Element, { before: boolean; confirmed: boolean }>;
}

function readSwitch(element: Element): boolean | null {
  // In the live xg-icon variant aria-checked stays "true" even while off.
  // Wait through inconsistent intermediate commits of the two native classes.
  if (element.matches('xg-icon.xgplayer-immersive-switch-setting button.xg-switch')) {
    const player = element.closest(PLAYER);
    if (!player) return null;
    const checked = element.classList.contains('xg-switch-checked');
    return checked === player.classList.contains('immersive-player-switch-on') ? checked : null;
  }
  const checked = element.getAttribute('aria-checked') ?? element.getAttribute('aria-pressed');
  if (checked === 'true' || checked === 'false') return checked === 'true';
  const state = element.getAttribute('data-state');
  if (state === 'on' || state === 'checked') return true;
  if (state === 'off' || state === 'unchecked') return false;
  if (
    element.matches(NATIVE_DANMAKU) &&
    element.getAttribute('aria-describedby') === element.getAttribute('data-popupid')
  ) {
    const icon = element.querySelector(':scope > [role="img"] > svg');
    const dot = icon?.querySelector('rect')?.getAttribute('x');
    const tip = element.querySelector('[role="tooltip"].danmu-switch-box')?.textContent?.trim();
    // This variant has no checked state. Require the observed pair and reject
    // contradictions with the native action label, including during rerenders.
    const on = dot === '18' && !!icon?.querySelector('path[fill="#FE2C55" i]');
    const off = dot === '15.691' && !!icon?.querySelector('path[fill="#A1A1A1" i]');
    if (on && (!tip || tip.startsWith('关闭弹幕'))) return true;
    if (off && (!tip || /^(打开|开启)弹幕/.test(tip))) return false;
  }
  return null;
}

function switchKind(element: Element): SwitchKind | undefined {
  if (element.matches(IMMERSIVE_SWITCH)) return 'immersive';
  if (element.matches(DANMAKU_SWITCH)) return 'danmaku';
}

function isLoginEntry(element: Element): boolean {
  if (!element.isConnected || !element.matches(HEADER_ENTRY) || !element.closest(HEADER))
    return false;
  const text = (element.textContent ?? '').replace(/\s+/g, '');
  return text === '登录' || text === '登录/注册';
}

export function createDouyinPlayerPreferences(
  env: EnhancementEnvironment,
  features: FeatureFlags,
): SiteEnhancement {
  const doc = env.document;
  const runtime = env.runtime;
  const hub = runtime?.hub ?? ObserverHub.forDocument(doc);
  const scope = runtime?.scope.child() ?? new ResourceScope(new ResourceRegistry());
  const scheduler = runtime?.scheduler ?? new TaskScheduler();
  const preferences = (runtime?.session.get(SESSION_KEY) as PlayerSession | undefined) ?? {
    choices: new Map<SwitchKind, boolean>(),
    initialized: new WeakSet<Element>(),
    attempts: new WeakMap<Element, { before: boolean; confirmed: boolean }>(),
  };
  const pendingChoices = new Map<SwitchKind, { control: Element; before: boolean; time: number }>();
  const controls = new Set<Element>();
  const waiting = new Set<Element>();
  const known = new Set<Element>();
  const players = new Set<Element>();
  const currentPlayers = new Set<Element>();
  function eligible(control: Element): boolean {
    if (
      !control.isConnected ||
      control.closest(`${NON_PLAYBACK}, ${UNAVAILABLE}`) ||
      runtime?.protects?.(control)
    )
      return false;
    if (currentPlayers.size) return currentPlayers.size === 1 && !!control.closest(ACTIVE_PLAYER);
    return players.size < 2 && (players.size === 0 || !!control.closest(PLAYER));
  }
  const wanted = (kind: SwitchKind) => preferences.choices.get(kind) ?? kind === 'immersive';
  function outcome(kind: SwitchKind): PlayerState {
    if (!features.player) return 'disabled';
    if (!active()) return 'blocked';
    const candidates = [...known].filter((c) => switchKind(c) === kind && eligible(c));
    if (!candidates.length)
      return currentPlayers.size > 1 || (!currentPlayers.size && players.size > 1)
        ? 'ambiguous'
        : 'missing';
    if (candidates.length !== 1) return 'ambiguous';
    const element = candidates[0]!;
    const current = readSwitch(element);
    if (current === null) return 'unreadable';
    if (current !== wanted(kind)) return 'unconfirmed';
    if (preferences.choices.has(kind)) return 'user';
    return preferences.attempts.has(element) ? 'applied' : 'matched';
  }
  const inputs = new Set<Element>();
  const owner = 'douyin-' + crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36);
  const hiddenInputs = new Set<Element>();
  const loginEntries = new Set<Element>();
  const headers = new WeakSet<Element>();
  let style: HTMLStyleElement | null = null;
  let started = false;
  let seeded = false;
  let inputsDirty = false;
  let loggedOut = false;

  const now = (): number => doc.defaultView?.performance.now() ?? performance.now();
  const active = (): boolean => {
    if (!features.player || !(runtime?.allows('player') ?? true)) return false;
    try {
      const url = new URL(env.getUrl(), 'https://www.douyin.com/');
      if (
        (url.protocol !== 'https:' && url.protocol !== 'http:') ||
        (url.hostname !== 'douyin.com' && !url.hostname.endsWith('.douyin.com')) ||
        url.hostname === 'live.douyin.com' ||
        /^\/(?:live|login|passport)(?:\/|$)/i.test(url.pathname)
      )
        return false;
      const { pageType } = runtime?.getContext() ?? classifyPageRoute('douyin', url);
      return pageType !== 'live' && pageType !== 'login';
    } catch {
      return false;
    }
  };

  function rememberChoices(): void {
    // A site can update gate evidence in the same turn as a trusted click.
    // Remember its observed result without performing any additional writes.
    for (const [kind, { control, before, time }] of pendingChoices) {
      const current = readSwitch(control);
      if (now() - time > CHOICE_WINDOW_MS) {
        pendingChoices.delete(kind);
      } else if (current !== null && current !== before) {
        preferences.choices.set(kind, current);
        pendingChoices.delete(kind);
      } else if (!control.isConnected) {
        pendingChoices.delete(kind);
      }
    }
  }

  const onClick = (event: Event): void => {
    // Native programmatic clicks and server-side state updates are not user intent.
    if (!event.isTrusted || !features.player) return;
    const target = event.target as Element | null;
    const control =
      target?.nodeType === 1
        ? (target.closest(SWITCH) ??
          target.closest(IMMERSIVE_CONTAINER)?.querySelector(IMMERSIVE_SWITCH))
        : null;
    if (!control || !eligible(control)) return;
    const kind = switchKind(control);
    const before = readSwitch(control);
    if (!kind || before === null) return;
    const previous = pendingChoices.get(kind);
    if (
      event.type === 'click' &&
      previous?.control === control &&
      now() - previous.time <= CHOICE_WINDOW_MS
    ) {
      rememberChoices();
      return;
    }
    preferences.initialized.add(control);
    preferences.attempts.delete(control);
    pendingChoices.set(kind, { control, before, time: now() });
    queueMicrotask(() => {
      if (!scope.disposed) rememberChoices();
    });
  };

  function forMatches(root: Element, selector: string, visit: (element: Element) => void): void {
    if (root.matches(selector)) visit(root);
    root.querySelectorAll(selector).forEach(visit);
  }

  function discoverEntry(entry: Element): void {
    if (isLoginEntry(entry)) {
      loginEntries.add(entry);
      const header = entry.closest(HEADER);
      if (header) headers.add(header);
    } else {
      loginEntries.delete(entry);
    }
  }

  function discover(root: Element): void {
    forMatches(root, PLAYER + ', ' + ACTIVE_PLAYER, (el) => {
      if (el.matches(PLAYER)) players.add(el);
      if (el.matches(ACTIVE_PLAYER)) currentPlayers.add(el);
    });
    forMatches(
      root,
      `${SWITCH}, ${LOGGED_OUT_DANMAKU}, header button, header a, .header-ui button, .header-ui a`,
      (element) => {
        if (element.matches(SWITCH)) controls.add(element);
        if (element.matches(LOGGED_OUT_DANMAKU)) {
          inputs.add(element);
          inputsDirty = true;
        }
        discoverEntry(element);
      },
    );
  }

  function syncInputs(shouldHide: boolean): void {
    const canHide = (input: Element) =>
      !input.closest('[data-e2e="feed-live"],[data-e2e="live-player"],[data-e2e="feed-video"]') &&
      !runtime?.protects?.(input);
    const hide = shouldHide
      ? [...inputs].filter((input) => canHide(input) && !input.hasAttribute(HIDE_MARKER))
      : [];
    const restore = [...hiddenInputs].filter(
      (input) => !shouldHide || !inputs.has(input) || !canHide(input),
    );
    if (!hide.length && !restore.length && (!hiddenInputs.size || style?.isConnected)) return;
    hub.write(() => {
      for (const input of restore) {
        if (input.getAttribute(HIDE_MARKER) === owner) input.removeAttribute(HIDE_MARKER);
        hiddenInputs.delete(input);
      }
      if ((hide.length || hiddenInputs.size) && doc.documentElement && !style?.isConnected) {
        style = doc.createElement('style');
        style.setAttribute('data-wumen-player-style', 'douyin');
        style.textContent = `[${HIDE_MARKER}="${owner}"]{display:none!important}`;
        (doc.head ?? doc.documentElement).append(style);
      }
      for (const input of hide) {
        input.setAttribute(HIDE_MARKER, owner);
        hiddenInputs.add(input);
      }
      if (!hiddenInputs.size) {
        style?.remove();
        style = null;
      }
    });
  }

  function toggle(control: HTMLElement): void {
    // Only the icon receives the native toggle. Its focusable parent hosts
    // the tooltip, and clicking that parent has no effect on the real player.
    const target = control.matches(NATIVE_DANMAKU)
      ? control.querySelector<HTMLElement>(':scope > span[role="img"]')
      : control;
    target?.click();
  }

  function releaseControls(): void {
    if (!active() || runtime?.isDeparting?.() === false) return;
    for (const element of known) {
      const attempt = preferences.attempts.get(element);
      if (!attempt || !eligible(element) || !attempt.confirmed) continue;
      if (readSwitch(element) === !attempt.before) {
        preferences.attempts.delete(element);
        preferences.initialized.delete(element);
        toggle(element as HTMLElement);
      }
    }
  }

  const sync = (): void => {
    const allowed = active();
    rememberChoices();
    if (!allowed) {
      inputsDirty = true;
      syncInputs(false);
      return;
    }
    if (!seeded && doc.documentElement) {
      seeded = true;
      discover(doc.documentElement);
    }
    if (inputsDirty || loggedOut !== loginEntries.size > 0 || (style && !style.isConnected)) {
      loggedOut = loginEntries.size > 0;
      inputsDirty = false;
      syncInputs(loggedOut);
    }
    const affected = [...controls];
    controls.clear();
    scheduler.countNodes(affected.length);
    for (const control of affected) {
      waiting.delete(control);
      if (!control.isConnected) continue;
      known.add(control);
      if (preferences.initialized.has(control)) {
        const attempt = preferences.attempts.get(control);
        if (attempt && readSwitch(control) === !attempt.before) attempt.confirmed = true;
        continue;
      }
      const kind = switchKind(control);
      if (!kind) continue;
      const current = readSwitch(control);
      const nativeControl = control as HTMLElement;
      if (current === null || !eligible(control) || typeof nativeControl.click !== 'function') {
        waiting.add(control);
        continue;
      }
      if (!active()) break;
      // The first readable, available state initializes this DOM control. Never
      // retry a click or fight later updates on that control, even across routes.
      preferences.initialized.add(control);
      if (current !== wanted(kind)) {
        const attempt = { before: current, confirmed: false };
        preferences.attempts.set(control, attempt);
        toggle(nativeControl);
        attempt.confirmed = readSwitch(control) === !current;
        if (!attempt.confirmed)
          scheduler.schedule(
            scope,
            'verify-' + kind,
            () => {
              if (control.isConnected && readSwitch(control) === !current) attempt.confirmed = true;
            },
            120,
          );
      }
    }
  };

  return {
    start(): void {
      if (started || scope.disposed || !features.player) return;
      started = true;
      runtime?.session.set(SESSION_KEY, preferences);
      scope.add('dom', () => {
        rememberChoices();
        releaseControls();
        pendingChoices.clear();
        known.clear();
        currentPlayers.clear();
        players.clear();
        controls.clear();
        waiting.clear();
        inputs.clear();
        loginEntries.clear();
        syncInputs(false);
      });
      scope.listen(doc, 'pointerdown', onClick, true);
      scope.listen(doc, 'click', onClick, true);
      hub.subscribe(
        scope,
        (batch) => {
          if (!active() && seeded && hiddenInputs.size) syncInputs(false);
          if (seeded) {
            for (const root of batch.added) {
              discover(root);
              const owner = root.parentElement?.closest(NATIVE_DANMAKU);
              if (owner) controls.add(owner);
            }
            for (const [element, attrs] of batch.attributes) {
              if (element.matches(SWITCH)) controls.add(element);
              if (attrs.has('data-e2e')) {
                const wasActive = currentPlayers.delete(element);
                if (element.matches(ACTIVE_PLAYER)) currentPlayers.add(element);
                if (
                  wasActive ||
                  currentPlayers.has(element) ||
                  element.matches('[data-e2e="feed-video"],[data-e2e="feed-live"]')
                ) {
                  inputsDirty = true;
                  for (const c of known) controls.add(c);
                }
              }
              if (attrs.has('class')) {
                const wasPlayer = players.delete(element);
                if (element.matches(PLAYER)) players.add(element);
                if (wasPlayer || players.has(element))
                  for (const c of known) if (element.contains(c)) controls.add(c);
              }
              if (attrs.has('x') || attrs.has('fill')) {
                const native = element.closest(NATIVE_DANMAKU);
                if (native) controls.add(native);
              }
              if (attrs.has('class') || attrs.has('data-e2e')) {
                if (element.matches(LOGGED_OUT_DANMAKU)) {
                  inputs.add(element);
                  inputsDirty = true;
                } else if (inputs.delete(element)) {
                  inputsDirty = true;
                }
              }
              if (attrs.has('class')) {
                if (element.matches(`${IMMERSIVE_CONTAINER}, .danmaku-switch`))
                  forMatches(element, SWITCH, (control) => controls.add(control));
                if (element.matches(HEADER) || headers.has(element))
                  forMatches(element, HEADER_ENTRY, discoverEntry);
              }
              if ([...attrs].some((name) => name !== 'aria-checked' && name !== 'data-state')) {
                for (const control of waiting) if (element.contains(control)) controls.add(control);
              }
            }
            for (const element of [...batch.text, ...batch.parents]) {
              const entry = element.closest(HEADER_ENTRY);
              if (entry && entry.closest(HEADER)) discoverEntry(entry);
            }
            if (batch.removed.length) {
              let changed = false;
              for (const group of [currentPlayers, players, known])
                for (const c of group)
                  if (!c.isConnected) {
                    group.delete(c);
                    if (group !== known) changed = true;
                  }
              if (changed) for (const c of known) controls.add(c);
              for (const input of inputs) {
                if (!input.isConnected) {
                  inputs.delete(input);
                  inputsDirty = true;
                }
              }
              for (const entry of loginEntries) if (!entry.isConnected) loginEntries.delete(entry);
              for (const control of waiting) if (!control.isConnected) waiting.delete(control);
            }
            if (pendingChoices.size) rememberChoices();
          }
          if (
            !seeded ||
            controls.size ||
            inputsDirty ||
            loggedOut !== loginEntries.size > 0 ||
            (style && !style.isConnected)
          ) {
            scheduler.schedule(scope, SESSION_KEY, sync, SYNC_DEBOUNCE_MS);
          }
        },
        {
          attributes: [
            'aria-checked',
            'aria-pressed',
            'aria-describedby',
            'data-popupid',
            'tabindex',
            'x',
            'fill',
            'data-state',
            'class',
            'data-e2e',
            'id',
            'role',
            'disabled',
            'aria-disabled',
            'hidden',
            'inert',
            'aria-hidden',
          ],
          characterData: true,
        },
      );
      sync();
    },
    refresh(): void {
      if (!started || scope.disposed) return;
      inputsDirty = true;
      for (const control of waiting) controls.add(control);
      sync();
    },
    getDiagnostics() {
      return {
        enabled: features.player,
        immersive: outcome('immersive'),
        danmaku: outcome('danmaku'),
      };
    },
    dispose(): void {
      scope.dispose();
    },
  };
}
