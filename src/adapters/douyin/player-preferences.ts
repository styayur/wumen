import type { EnhancementEnvironment, SiteEnhancement } from '@/core/enhancement';
import type { FeatureFlags } from '@/shared/types';

const IMMERSIVE_SWITCH =
  '.xgplayer-immersive-switch-setting button.xg-switch, .douyin-player-immersive-switch-setting button.xg-switch, .douyin-player-immersive-switch-setting [role="switch"]';
const DANMAKU_SWITCH =
  '[data-e2e="danmaku-switch"], [data-e2e="danmaku-setting-switch"], .danmaku-switch button[role="switch"], .danmaku-switch [role="switch"]';
const LOGGED_OUT_DANMAKU =
  '.danmakuInputContainer, [data-e2e="danmaku-input"], [data-e2e="danmaku-send"]';
const HIDE_MARKER = 'data-wumen-player-hidden';
const SYNC_DEBOUNCE_MS = 250;
const SELF_CLICK_WINDOW_MS = 800;

type SwitchKind = 'danmaku' | 'immersive';

interface SwitchRecord {
  attempted: boolean;
}

function readSwitch(element: Element): boolean | null {
  const checked = element.getAttribute('aria-checked');
  if (checked === 'true') {
    return true;
  }
  if (checked === 'false') {
    return false;
  }
  const state = element.getAttribute('data-state');
  if (state === 'on' || state === 'checked') {
    return true;
  }
  if (state === 'off' || state === 'unchecked') {
    return false;
  }
  return null;
}

function isLoggedOut(doc: Document): boolean {
  const header = doc.querySelector('header, .header-ui');
  if (!header) {
    return false;
  }
  return Array.from(header.querySelectorAll('button, a')).some((element) => {
    const text = (element.textContent ?? '').replace(/\s+/g, '');
    return text === '登录' || text === '登录/注册';
  });
}

export function createDouyinPlayerPreferences(
  env: EnhancementEnvironment,
  features: FeatureFlags,
): SiteEnhancement {
  const doc = env.document;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let observer: MutationObserver | null = null;
  let style: HTMLStyleElement | null = null;
  let disposed = false;
  let routeKey = '';
  const records = new Map<Element, Record<SwitchKind, SwitchRecord>>();
  const selfClicks = new WeakMap<Element, number>();
  const userChoice: Partial<Record<SwitchKind, boolean>> = {};
  const hiddenInputs = new Set<Element>();

  const now = (): number => doc.defaultView?.performance?.now() ?? Date.now();

  const active = (): boolean => {
    if (features.player !== true || disposed) {
      return false;
    }
    try {
      const url = new URL(env.getUrl(), 'https://www.douyin.com/');
      if (url.hostname !== 'douyin.com' && !url.hostname.endsWith('.douyin.com')) {
        return false;
      }
      return !url.pathname.startsWith('/live');
    } catch {
      return false;
    }
  };

  const recordFor = (element: Element): Record<SwitchKind, SwitchRecord> => {
    let record = records.get(element);
    if (!record) {
      record = {
        danmaku: { attempted: false },
        immersive: { attempted: false },
      };
      records.set(element, record);
    }
    return record;
  };

  const applySwitch = (selector: string, kind: SwitchKind, defaultOn: boolean): void => {
    let controls: Element[] = [];
    try {
      controls = Array.from(doc.querySelectorAll(selector));
    } catch {
      return;
    }
    for (const control of controls) {
      if (control.closest('.danmakuInputContainer, [data-wumen-player-hidden]')) {
        continue;
      }
      const record = recordFor(control)[kind];
      if (record.attempted) {
        continue;
      }
      const current = readSwitch(control);
      if (current === null) {
        continue;
      }
      const desired = userChoice[kind] ?? defaultOn;
      if (current === desired) {
        continue;
      }
      record.attempted = true;
      selfClicks.set(control, now());
      (control as HTMLElement).click();
    }
  };

  const syncHiddenInput = (): void => {
    let inputs: Element[] = [];
    try {
      inputs = Array.from(doc.querySelectorAll(LOGGED_OUT_DANMAKU));
    } catch {
      return;
    }
    const shouldHide = isLoggedOut(doc) && inputs.length > 0;
    if (shouldHide) {
      if (!style) {
        style = doc.createElement('style');
        style.setAttribute('data-wumen-player-style', 'douyin');
        style.textContent = `[${HIDE_MARKER}]{display:none!important}`;
        (doc.head ?? doc.documentElement).append(style);
      }
      for (const input of inputs) {
        if (!input.hasAttribute(HIDE_MARKER)) {
          input.setAttribute(HIDE_MARKER, 'douyin');
          hiddenInputs.add(input);
        }
      }
      return;
    }
    for (const input of [...hiddenInputs]) {
      if (!input.isConnected || !shouldHide) {
        input.removeAttribute(HIDE_MARKER);
        hiddenInputs.delete(input);
      }
    }
    if (hiddenInputs.size === 0) {
      style?.remove();
      style = null;
    }
  };

  const sync = (): void => {
    if (!active()) {
      return;
    }
    const key = env.getUrl();
    if (key !== routeKey) {
      routeKey = key;
      records.clear();
    }
    applySwitch(DANMAKU_SWITCH, 'danmaku', false);
    applySwitch(IMMERSIVE_SWITCH, 'immersive', true);
    syncHiddenInput();
  };

  const schedule = (): void => {
    if (disposed || timer !== null) {
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      sync();
    }, SYNC_DEBOUNCE_MS);
  };

  const rememberUserChoice = (target: Element, kind: SwitchKind): void => {
    const clickedAt = selfClicks.get(target);
    if (clickedAt !== undefined && now() - clickedAt < SELF_CLICK_WINDOW_MS) {
      return;
    }
    const current = readSwitch(target);
    if (current !== null) {
      userChoice[kind] = current;
    }
  };

  const onMutations = (mutations: MutationRecord[]): void => {
    for (const mutation of mutations) {
      if (mutation.type !== 'attributes' || mutation.attributeName !== 'aria-checked') {
        continue;
      }
      const target = mutation.target;
      if (target.nodeType !== 1) {
        continue;
      }
      const element = target as Element;
      if (element.matches(IMMERSIVE_SWITCH)) {
        rememberUserChoice(element, 'immersive');
      } else if (element.matches(DANMAKU_SWITCH)) {
        rememberUserChoice(element, 'danmaku');
      }
    }
    schedule();
  };

  return {
    start(): void {
      if (doc.documentElement) {
        observer = new MutationObserver(onMutations);
        observer.observe(doc.documentElement, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['aria-checked', 'class'],
        });
      }
      sync();
    },
    dispose(): void {
      disposed = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      observer?.disconnect();
      observer = null;
      for (const input of hiddenInputs) {
        input.removeAttribute(HIDE_MARKER);
      }
      hiddenInputs.clear();
      style?.remove();
      style = null;
      records.clear();
    },
  };
}
