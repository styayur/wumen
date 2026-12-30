import type { EnhancementEnvironment, SiteEnhancement } from '@/core/enhancement';
import { ObserverHub } from '@/core/observation';
import { classifyPageRoute } from '@/core/page-context';
import { planFor } from '@/core/page-context/capabilities';
import { ResourceRegistry, ResourceScope, TaskScheduler } from '@/core/runtime';
import { requireSiteById } from '@/shared/sites';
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
const MEDIA_EVENTS = ['loadstart', 'emptied', 'loadedmetadata', 'durationchange', 'playing'];
const NON_PLAYBACK = `${LOGGED_OUT_DANMAKU}, form, #login-panel, [id^="login-full-panel-"], .login-mask, [class*="login-panel"], [data-e2e="living-container"], [data-e2e="live-player"], [data-e2e="feed-live"], [data-e2e="feed-video"], [${HIDE_MARKER}]`;
const UNAVAILABLE = ':disabled, [aria-disabled="true"], [hidden], [inert], [aria-hidden="true"]';
const SYNC_DEBOUNCE_MS = 250;
const CHOICE_WINDOW_MS = 800;
const VERIFY_DELAY_MS = 600;
const MAX_TOGGLE_ATTEMPTS = 3;
const SESSION_KEY = 'douyin:player-preferences';

type SwitchKind = 'danmaku' | 'immersive';

interface ToggleAttempt {
  before: boolean;
  confirmed: boolean;
  tries: number;
  surface: number;
}

interface AppliedToggle {
  before: boolean;
}

interface PlayerSession {
  /** Survives adapter rebuilds so a deliberate user choice is never lost. */
  choices: Map<SwitchKind, boolean>;
}

interface Surface {
  root: Element | null;
  video: Element | null;
  media: string;
  clear: Element | null;
  danmaku: Element | null;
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
  const preferences =
    (runtime?.session.get(SESSION_KEY) as PlayerSession | undefined) ??
    ({ choices: new Map<SwitchKind, boolean>() } satisfies PlayerSession);
  // DOM-control state belongs to this document instance only. Reusing it across
  // an SPA rebuild would skip a fresh control that happens to be the same node.
  const initialized = new WeakSet<Element>();
  const attempts = new WeakMap<Element, ToggleAttempt>();
  // Survives a media-surface rescan: a confirmed native change still belongs to
  // Wumen even after the click attempt record is replaced, so the gate can
  // revert it before player access is revoked.
  const applied = new WeakMap<Element, AppliedToggle>();
  const pendingChoices = new Map<
    SwitchKind,
    { control: Element; before: boolean | null; time: number }
  >();
  const cancelChoiceChecks = new Map<SwitchKind, () => void>();
  const controls = new Set<Element>();
  const waiting = new Set<Element>();
  const known = new Set<Element>();
  const players = new Set<Element>();
  const currentPlayers = new Set<Element>();
  let surface: Surface = { root: null, video: null, media: '', clear: null, danmaku: null };
  let allowedBefore = false;
  let surfaceChanges = 0;
  function eligible(control: Element): boolean {
    if (
      doc.fullscreenElement ||
      !control.isConnected ||
      control.closest(`${NON_PLAYBACK}, ${UNAVAILABLE}`) ||
      runtime?.protects?.(control)
    )
      return false;
    if (currentPlayers.size) return currentPlayers.size === 1 && !!control.closest(ACTIVE_PLAYER);
    return players.size < 2 && (players.size === 0 || !!control.closest(PLAYER));
  }
  function unambiguous(control: Element, kind: SwitchKind): boolean {
    if (!eligible(control)) return false;
    for (const other of known)
      if (other !== control && switchKind(other) === kind && eligible(other)) return false;
    return true;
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
    return applied.has(element) || attempts.get(element)?.confirmed ? 'applied' : 'matched';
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
  let plannedRoute: string | undefined;
  let hasPlayback = false;

  const now = (): number => doc.defaultView?.performance.now() ?? performance.now();
  const supportsPlayback = (): boolean => {
    try {
      const url = new URL(env.getUrl(), 'https://www.douyin.com/');
      if (
        (url.protocol !== 'https:' && url.protocol !== 'http:') ||
        (url.hostname !== 'douyin.com' && !url.hostname.endsWith('.douyin.com')) ||
        url.hostname === 'live.douyin.com' ||
        /^\/(?:live|login|passport)(?:\/|$)/i.test(url.pathname)
      )
        return false;
      if (plannedRoute !== url.href) {
        const { pageType, routeKey } = runtime?.getContext() ?? classifyPageRoute('douyin', url);
        if (routeKey !== url.href) return false;
        hasPlayback = planFor(requireSiteById('douyin'), pageType).features.includes('player');
        plannedRoute = url.href;
      }
      return hasPlayback;
    } catch {
      return false;
    }
  };
  const active = () =>
    features.player &&
    !runtime?.isUserInitiated?.() &&
    (runtime?.allows('player') ?? true) &&
    supportsPlayback();

  function rememberChoices(): void {
    // A site can update gate evidence in the same turn as a trusted click.
    // Remember its observed result without performing any additional writes.
    for (const [kind, { control, before, time }] of pendingChoices) {
      const current = readSwitch(control);
      const expired = now() - time > CHOICE_WINDOW_MS || !control.isConnected;
      if (!expired) {
        if (current === null) {
          // The logged-out icon variant can stay unreadable for a moment. Its
          // first readable state inside the choice window is the user's result.
        } else if (before === null || current !== before) {
          preferences.choices.set(kind, current);
          pendingChoices.delete(kind);
        }
        continue;
      }
      // The window closed. A switch click inverts its state, so an unreadable
      // result still carries the user's intent and must not be overwritten.
      if (current !== null && (before === null || current !== before)) {
        preferences.choices.set(kind, current);
      } else if (current === null) {
        preferences.choices.set(kind, before === null ? !wanted(kind) : !before);
      } else {
        pendingChoices.delete(kind);
        continue;
      }
      pendingChoices.delete(kind);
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
    // A trusted click is the strongest evidence of intent. Record it even if a
    // transient gate protection is present; this path never writes to the DOM.
    if (!control || !control.isConnected || control.closest(UNAVAILABLE)) return;
    const kind = switchKind(control);
    const before = readSwitch(control);
    if (!kind) return;
    const previous = pendingChoices.get(kind);
    if (
      event.type === 'click' &&
      previous?.control === control &&
      now() - previous.time <= CHOICE_WINDOW_MS
    ) {
      rememberChoices();
      return;
    }
    initialized.add(control);
    attempts.delete(control);
    applied.delete(control);
    pendingChoices.set(kind, { control, before, time: now() });
    queueMicrotask(() => {
      if (!scope.disposed) rememberChoices();
    });
    // The native switch may change state without a DOM batch this layer
    // observes. Confirm the trusted choice within the user-choice window
    // instead of waiting for unrelated mutations.
    cancelChoiceChecks.get(kind)?.();
    const checks = [120, 400, 700, 900].map((delay) =>
      scheduler.schedule(
        scope,
        `choice-${kind}-${delay}`,
        () => {
          rememberChoices();
          if (pendingChoices.has(kind)) return;
          // The choice unresolved or recorded; let normal sync resume.
          for (const knownControl of known) controls.add(knownControl);
          scheduler.schedule(scope, SESSION_KEY, sync, 0);
        },
        delay,
      ),
    );
    cancelChoiceChecks.set(kind, () => checks.forEach((cancel) => cancel()));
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

  function onMediaEvent(event: Event): void {
    if (scope.disposed) return;
    const video = event.target as Element | null;
    if (video?.localName !== 'video' || !video.isConnected || !active()) return;
    scheduler.schedule(scope, SESSION_KEY, sync, SYNC_DEBOUNCE_MS);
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

  function currentSurface(): Surface {
    const root =
      doc.querySelector(ACTIVE_PLAYER) ??
      doc.querySelector('.modalPlayer.xgplayer') ??
      doc.querySelector(PLAYER) ??
      null;
    const video = root?.querySelector('video') ?? doc.querySelector('video') ?? null;
    return {
      root,
      video,
      media: video ? video.currentSrc || video.getAttribute('src') || '' : '',
      clear: doc.querySelector(IMMERSIVE_SWITCH) ?? null,
      danmaku: doc.querySelector(DANMAKU_SWITCH) ?? null,
    };
  }

  // A freshly mounted player can ignore the first toggle until its native
  // handlers are ready. Re-read and retry a bounded number of times, and stop
  // immediately on a user click, a media-surface change or a third state.
  function verifyToggle(control: Element, kind: SwitchKind, attempt: ToggleAttempt): void {
    if (scope.disposed || attempts.get(control) !== attempt) return;
    const nativeControl = control as HTMLElement;
    if (!control.isConnected || typeof nativeControl.click !== 'function') return;
    if (
      attempt.surface !== surfaceChanges ||
      !active() ||
      pendingChoices.has(kind) ||
      !unambiguous(control, kind) ||
      !sameSurface(currentSurface())
    )
      return;
    const current = readSwitch(control);
    if (current === null) return;
    if (current === wanted(kind)) {
      attempt.confirmed = true;
      applied.set(control, { before: attempt.before });
      return;
    }
    if (current !== attempt.before || attempt.tries >= MAX_TOGGLE_ATTEMPTS) return;
    attempt.tries += 1;
    toggle(nativeControl);
    attempt.confirmed = readSwitch(control) === wanted(kind);
    if (attempt.confirmed) applied.set(control, { before: attempt.before });
    else scheduleVerify(control, kind, attempt, VERIFY_DELAY_MS * attempt.tries);
  }

  function scheduleVerify(
    control: Element,
    kind: SwitchKind,
    attempt: ToggleAttempt,
    delayMs: number,
  ): void {
    scheduler.schedule(
      scope,
      `verify-${kind}-${attempt.tries}`,
      () => verifyToggle(control, kind, attempt),
      delayMs,
    );
  }

  function releaseApplied(): void {
    // Reverting our own confirmed toggle never touches a user choice: a
    // trusted click drops ownership. `applied` survives rescan, so a gate
    // block still restores the pre-Wumen state after the video surface moved.
    for (const element of new Set([...known, ...controls])) {
      const owned = applied.get(element);
      if (!owned) continue;
      if (!element.isConnected) {
        applied.delete(element);
        attempts.delete(element);
        initialized.delete(element);
        continue;
      }
      if (runtime?.isUserInitiated?.() || !eligible(element)) continue;
      const current = readSwitch(element);
      if (current === !owned.before) toggle(element as HTMLElement);
      applied.delete(element);
      attempts.delete(element);
      initialized.delete(element);
    }
  }

  function sameSurface(next: Surface): boolean {
    return (
      surface.root === next.root &&
      surface.video === next.video &&
      surface.media === next.media &&
      surface.clear === next.clear &&
      surface.danmaku === next.danmaku
    );
  }

  const sync = (): void => {
    const allowed = active();
    rememberChoices();
    if (!allowed) {
      if (allowedBefore) {
        releaseApplied();
        for (const control of known) {
          attempts.delete(control);
          initialized.delete(control);
        }
      }
      allowedBefore = false;
      inputsDirty = true;
      syncInputs(false);
      return;
    }
    if (!allowedBefore) {
      allowedBefore = true;
      // A gate or feature transition must reconsider every known control.
      for (const control of known) controls.add(control);
      for (const control of waiting) controls.add(control);
    }
    const next = currentSurface();
    if (!sameSurface(next)) {
      const hadSurface =
        surface.root !== null ||
        surface.video !== null ||
        surface.media !== '' ||
        surface.clear !== null ||
        surface.danmaku !== null;
      if (hadSurface) surfaceChanges += 1;
      surface = next;
      // The active video, its source, player root or switch controls moved. A
      // recycled control must be read and initialized against the new surface.
      for (const control of new Set([...known, ...controls, ...waiting])) {
        if (control.isConnected) controls.add(control);
        initialized.delete(control);
        attempts.delete(control);
        const owned = applied.get(control);
        // Our own change stays owned while it persists; a site reset or a
        // disconnected node ends ownership until the control is re-read.
        if (owned && (!control.isConnected || readSwitch(control) === owned.before))
          applied.delete(control);
      }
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
    for (const control of affected) if (control.isConnected) known.add(control);
    scheduler.countNodes(affected.length);
    for (const control of affected) {
      waiting.delete(control);
      if (!control.isConnected) continue;
      if (initialized.has(control)) {
        const attempt = attempts.get(control);
        if (attempt && readSwitch(control) === !attempt.before) {
          attempt.confirmed = true;
          applied.set(control, { before: attempt.before });
        }
        continue;
      }
      const kind = switchKind(control);
      if (!kind) continue;
      // A trusted click is still within its observation window. Do not
      // overwrite it with the default while its native result is unreadable.
      if (pendingChoices.has(kind)) {
        waiting.add(control);
        continue;
      }
      const current = readSwitch(control);
      const nativeControl = control as HTMLElement;
      if (
        current === null ||
        !unambiguous(control, kind) ||
        typeof nativeControl.click !== 'function'
      ) {
        waiting.add(control);
        continue;
      }
      if (!active()) break;
      // The first readable, available state initializes this DOM control. A
      // control that ignores its first click gets a bounded retry; once the
      // preference matches, later unrelated mutations never click again.
      initialized.add(control);
      if (current !== wanted(kind)) {
        const attempt: ToggleAttempt = {
          before: current,
          confirmed: false,
          tries: 1,
          surface: surfaceChanges,
        };
        attempts.set(control, attempt);
        toggle(nativeControl);
        attempt.confirmed = readSwitch(control) === wanted(kind);
        if (attempt.confirmed) applied.set(control, { before: current });
        else scheduleVerify(control, kind, attempt, VERIFY_DELAY_MS);
      }
    }
  };

  return {
    start(): void {
      if (started || scope.disposed || !features.player || !supportsPlayback()) return;
      started = true;
      runtime?.session.set(SESSION_KEY, preferences);
      scope.add('dom', () => {
        rememberChoices();
        releaseApplied();
        pendingChoices.clear();
        known.clear();
        currentPlayers.clear();
        players.clear();
        cancelChoiceChecks.clear();
        controls.clear();
        waiting.clear();
        inputs.clear();
        loginEntries.clear();
        syncInputs(false);
      });
      scope.listen(doc, 'pointerdown', onClick, true);
      scope.listen(doc, 'click', onClick, true);
      // Capture events once per route. Per-video listener closures held every
      // detached feed item in the route's cleanup scope until navigation.
      for (const type of MEDIA_EVENTS) scope.listen(doc, type, onMediaEvent, true);
      scope.listen(doc, 'fullscreenchange', () => {
        if (doc.fullscreenElement) return;
        for (const control of waiting) controls.add(control);
        scheduler.schedule(scope, SESSION_KEY, sync, SYNC_DEBOUNCE_MS);
      });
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
                    changed = true;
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
      for (const control of known) controls.add(control);
      sync();
    },
    getDiagnostics() {
      return {
        enabled: features.player,
        immersive: outcome('immersive'),
        danmaku: outcome('danmaku'),
        surfaceChanges,
      };
    },
    dispose(): void {
      scope.dispose();
    },
  };
}
