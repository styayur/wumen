import type { EnhancementEnvironment, SiteEnhancement } from '@/core/enhancement';
import { ObserverHub } from '@/core/observation';
import { classifyPageRoute } from '@/core/page-context';
import { ResourceRegistry, ResourceScope, TaskScheduler } from '@/core/runtime';
import type { FeatureFlags } from '@/shared/types';

const IMMERSIVE_CONTAINER =
  '.xgplayer-immersive-switch-setting, .douyin-player-immersive-switch-setting';
const IMMERSIVE_SWITCH =
  '.xgplayer-immersive-switch-setting button.xg-switch, .douyin-player-immersive-switch-setting button.xg-switch, .douyin-player-immersive-switch-setting [role="switch"]';
const DANMAKU_SWITCH =
  '[data-e2e="danmaku-switch"], [data-e2e="danmaku-setting-switch"], .danmaku-switch [role="switch"]';
const SWITCH = `${DANMAKU_SWITCH}, ${IMMERSIVE_SWITCH}`;
const LOGGED_OUT_DANMAKU =
  '.danmakuInputContainer, [data-e2e="danmaku-input"], [data-e2e="danmaku-send"]';
const HEADER = 'header, .header-ui';
const HEADER_ENTRY = 'button, a';
const HIDE_MARKER = 'data-wumen-player-hidden';
const NON_PLAYBACK = `${LOGGED_OUT_DANMAKU}, #login-panel, .login-mask, [class*="login-panel"], [data-e2e="live-player"], [${HIDE_MARKER}]`;
const UNAVAILABLE = ':disabled, [aria-disabled="true"], [hidden], [inert], [aria-hidden="true"]';
const SYNC_DEBOUNCE_MS = 250;
const CHOICE_WINDOW_MS = 800;
const SESSION_KEY = 'douyin:player-preferences';

type SwitchKind = 'danmaku' | 'immersive';

interface PlayerSession {
  choices: Map<SwitchKind, boolean>;
  initialized: WeakSet<Element>;
}

function readSwitch(element: Element): boolean | null {
  const checked = element.getAttribute('aria-checked');
  if (checked === 'true' || checked === 'false') return checked === 'true';
  const state = element.getAttribute('data-state');
  if (state === 'on' || state === 'checked') return true;
  if (state === 'off' || state === 'unchecked') return false;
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
  };
  const pendingChoices = new Map<SwitchKind, { control: Element; before: boolean; time: number }>();
  const controls = new Set<Element>();
  const waiting = new Set<Element>();
  const inputs = new Set<Element>();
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
    if (!active()) {
      pendingChoices.clear();
      return;
    }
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
    if (!event.isTrusted || !active()) return;
    const target = event.target as Element | null;
    const control = target?.nodeType === 1 ? target.closest(SWITCH) : null;
    if (!control || control.closest(`${NON_PLAYBACK}, ${UNAVAILABLE}`)) return;
    const kind = switchKind(control);
    const before = readSwitch(control);
    if (!kind || before === null) return;
    preferences.initialized.add(control);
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
    const hide = shouldHide ? [...inputs].filter((input) => !input.hasAttribute(HIDE_MARKER)) : [];
    const restore = [...hiddenInputs].filter((input) => !shouldHide || !inputs.has(input));
    if (!hide.length && !restore.length && (!hiddenInputs.size || style?.isConnected)) return;
    hub.write(() => {
      for (const input of restore) {
        if (input.getAttribute(HIDE_MARKER) === 'douyin') input.removeAttribute(HIDE_MARKER);
        hiddenInputs.delete(input);
      }
      if ((hide.length || hiddenInputs.size) && doc.documentElement && !style?.isConnected) {
        style = doc.createElement('style');
        style.setAttribute('data-wumen-player-style', 'douyin');
        style.textContent = `[${HIDE_MARKER}]{display:none!important}`;
        (doc.head ?? doc.documentElement).append(style);
      }
      for (const input of hide) {
        input.setAttribute(HIDE_MARKER, 'douyin');
        hiddenInputs.add(input);
      }
      if (!hiddenInputs.size) {
        style?.remove();
        style = null;
      }
    });
  }

  const sync = (): void => {
    const allowed = active();
    rememberChoices();
    if (!allowed) {
      seeded = false;
      controls.clear();
      waiting.clear();
      inputs.clear();
      loginEntries.clear();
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
      if (preferences.initialized.has(control) || !control.isConnected) continue;
      const kind = switchKind(control);
      if (!kind) continue;
      const current = readSwitch(control);
      const nativeControl = control as HTMLElement;
      if (
        current === null ||
        control.closest(`${NON_PLAYBACK}, ${UNAVAILABLE}`) ||
        typeof nativeControl.click !== 'function'
      ) {
        waiting.add(control);
        continue;
      }
      if (!active()) break;
      // The first readable, available state initializes this DOM control. Never
      // retry a click or fight later updates on that control, even across routes.
      preferences.initialized.add(control);
      if (current !== (preferences.choices.get(kind) ?? kind === 'immersive'))
        nativeControl.click();
    }
  };

  return {
    start(): void {
      if (started || scope.disposed || !features.player) return;
      started = true;
      runtime?.session.set(SESSION_KEY, preferences);
      scope.add('dom', () => {
        rememberChoices();
        pendingChoices.clear();
        controls.clear();
        waiting.clear();
        inputs.clear();
        loginEntries.clear();
        syncInputs(false);
      });
      scope.listen(doc, 'click', onClick, true);
      hub.subscribe(
        scope,
        (batch) => {
          if (!active()) {
            if (seeded) sync();
            return;
          }
          if (seeded) {
            for (const root of batch.added) discover(root);
            for (const [element, attrs] of batch.attributes) {
              if (element.matches(SWITCH)) controls.add(element);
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
    dispose(): void {
      scope.dispose();
    },
  };
}
