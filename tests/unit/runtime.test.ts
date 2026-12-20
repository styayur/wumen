import { describe, expect, it, vi } from 'vitest';
import { createAdapterForSite } from '@/adapters';
import {
  ContentRuntime,
  type ContentContextLike,
  type RuntimeBridge,
  type RuntimeMessageHandler,
} from '@/entrypoints/wumen.content/runtime';
import { getSiteSettings } from '@/core/settings';
import type { RuntimeMessage } from '@/shared/messages';
import { requireSiteById } from '@/shared/sites';
import type { AdapterDiagnostics, SiteId, WumenSettings } from '@/shared/types';

const ZHIHU_URL = 'https://www.zhihu.com/question/1';

function initialSettings(enabled: boolean): WumenSettings {
  return {
    schemaVersion: 2,
    sites: { zhihu: { ...getSiteSettings({ schemaVersion: 2, sites: {} }, 'zhihu'), enabled } },
  };
}

function createFakeBridge(initial: WumenSettings) {
  let settings = initial;
  const settingsListeners = new Set<(next: WumenSettings) => void>();
  const messageListeners = new Set<RuntimeMessageHandler>();

  const bridge: RuntimeBridge = {
    async loadSettings() {
      return settings;
    },
    subscribeSettings(listener) {
      settingsListeners.add(listener);
      return () => settingsListeners.delete(listener);
    },
    subscribeMessages(listener) {
      messageListeners.add(listener);
      return () => messageListeners.delete(listener);
    },
  };

  async function setEnabled(siteId: SiteId, enabled: boolean): Promise<void> {
    const current = getSiteSettings(settings, siteId);
    settings = {
      ...settings,
      sites: { ...settings.sites, [siteId]: { ...current, enabled } },
    };
    for (const listener of [...settingsListeners]) {
      listener(settings);
    }
  }

  function send(message: RuntimeMessage): unknown {
    let response: unknown;
    for (const listener of [...messageListeners]) {
      const handled = listener(message, (value) => {
        response = value;
      });
      if (handled === true) {
        break;
      }
    }
    return response;
  }

  return {
    bridge,
    setEnabled,
    send,
    settingsListenerCount: () => settingsListeners.size,
    messageListenerCount: () => messageListeners.size,
  };
}

function getDiagnostics(env: ReturnType<typeof createFakeBridge>): AdapterDiagnostics {
  const response = env.send({ type: 'wumen:get-diagnostics' }) as {
    diagnostics: AdapterDiagnostics;
  };
  return response.diagnostics;
}

function mountFixture(): void {
  document.head.innerHTML = '';
  document.body.innerHTML = `
    <div class="Modal-backdrop"></div>
    <div class="signFlowModal">登录知乎</div>
    <div class="AppDownloadButton">打开 App</div>
    <div data-ad="1">广告</div>
    <article class="RichText" id="answer">正文内容</article>
  `;
}

function hiddenCount(): number {
  return document.querySelectorAll('[data-wumen-hidden]').length;
}

describe('content runtime lifecycle', () => {
  it('survives 50 pause/resume and route cycles without accumulating resources or DOM state', async () => {
    mountFixture();
    const env = createFakeBridge(initialSettings(true));
    const hooks: { invalidate: (() => void) | null } = { invalidate: null };
    const removeInvalidatedListener = vi.fn();
    const ctx: ContentContextLike = {
      onInvalidated(callback) {
        hooks.invalidate = callback;
        return removeInvalidatedListener;
      },
    };
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const createAdapter = vi.fn(createAdapterForSite);
    let url = ZHIHU_URL;

    const runtime = new ContentRuntime(requireSiteById('zhihu'), ctx, {
      bridge: env.bridge,
      document,
      getUrl: () => url,
      createAdapter,
    });
    await runtime.start();

    expect(hiddenCount()).toBeGreaterThan(0);
    expect(document.getElementById('answer')?.hasAttribute('data-wumen-copy')).toBe(true);
    expect(env.settingsListenerCount()).toBe(1);
    expect(env.messageListenerCount()).toBe(1);

    await runtime.start();
    expect(env.settingsListenerCount()).toBe(1);
    expect(env.messageListenerCount()).toBe(1);

    const initialEnvironment = createAdapter.mock.calls[0]?.[1];
    const registry = initialEnvironment?.scope?.registry;
    expect(registry).toBeDefined();
    expect(initialEnvironment?.scheduler).toBeDefined();
    const activeCounters = getDiagnostics(env).resourceCounters;
    expect(activeCounters).toMatchObject({ mutationObservers: 1, pageContexts: 1 });

    for (let cycle = 0; cycle < 50; cycle += 1) {
      await env.setEnabled('zhihu', false);
      expect(hiddenCount()).toBe(0);
      expect(document.getElementById('wumen-style')).toBeNull();
      expect(getDiagnostics(env).resourceCounters).toMatchObject({
        ledgerEntries: 0,
        eventListeners: 7, // Bridge pair, invalidation, two route and two page events.
        mutationObservers: 0,
        observerSubscriptions: 0,
        timers: 0,
        pendingTasks: 0,
        pageContexts: 0,
        domResources: 0,
      });

      await env.setEnabled('zhihu', true);
      await Promise.resolve();
      expect(hiddenCount()).toBeGreaterThan(0);
      expect(document.querySelectorAll('#wumen-style')).toHaveLength(1);
      expect(createAdapter.mock.lastCall?.[1].scope?.registry).toBe(registry);
      expect(createAdapter.mock.lastCall?.[1].scheduler).toBe(initialEnvironment?.scheduler);

      url = `https://www.zhihu.com/question/${cycle + 2}`;
      window.dispatchEvent(new Event('popstate'));
      const diagnostics = getDiagnostics(env);
      expect(diagnostics.url).toBe(url);
      expect(diagnostics.corePerformance?.generation).toBe(2);
      expect(diagnostics.resourceCounters).toEqual({
        ...activeCounters,
        released: expect.any(Number),
      });
      expect(document.querySelectorAll('#wumen-style')).toHaveLength(1);
    }
    expect(createAdapter).toHaveBeenCalledTimes(51);

    expect(env.settingsListenerCount()).toBe(1);
    expect(env.messageListenerCount()).toBe(1);
    expect(env.send({ type: 'wumen:ping' })).toMatchObject({
      ok: true,
      siteId: 'zhihu',
      running: true,
    });

    runtime.dispose();
    expect(env.settingsListenerCount()).toBe(0);
    expect(env.messageListenerCount()).toBe(0);
    expect(removeInvalidatedListener).toHaveBeenCalledTimes(1);
    expect(registry?.snapshot()).toEqual({
      observer: 0,
      subscription: 0,
      listener: 0,
      timer: 0,
      raf: 0,
      task: 0,
      context: 0,
      dom: 0,
      other: 0,
      released: expect.any(Number),
    });
    expect(removeSpy.mock.calls.filter(([type]) => type === 'popstate')).toHaveLength(1);
    expect(hiddenCount()).toBe(0);
    expect(document.getElementById('wumen-style')).toBeNull();

    const routeListenerAdds = addSpy.mock.calls.filter(([type]) => type === 'popstate');
    expect(routeListenerAdds).toHaveLength(1);

    await env.setEnabled('zhihu', true);
    await env.setEnabled('zhihu', false);
    expect(hiddenCount()).toBe(0);
    expect(env.send({ type: 'wumen:ping' })).toBeUndefined();

    runtime.dispose();
    expect(env.settingsListenerCount()).toBe(0);
    expect(hooks.invalidate).not.toBeNull();
  });

  it('disposes when the WXT context is invalidated and removes route listeners', async () => {
    mountFixture();
    const env = createFakeBridge(initialSettings(true));
    const hooks: { invalidate: (() => void) | null } = { invalidate: null };
    const ctx: ContentContextLike = {
      onInvalidated(callback) {
        hooks.invalidate = callback;
      },
    };
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const runtime = new ContentRuntime(requireSiteById('zhihu'), ctx, {
      bridge: env.bridge,
      document,
      getUrl: () => ZHIHU_URL,
    });
    await runtime.start();
    expect(hiddenCount()).toBeGreaterThan(0);

    hooks.invalidate?.();

    expect(env.settingsListenerCount()).toBe(0);
    expect(env.messageListenerCount()).toBe(0);
    expect(removeSpy.mock.calls.filter(([type]) => type === 'popstate')).toHaveLength(1);
    expect(hiddenCount()).toBe(0);
  });

  it('stops on SPA navigation away and resumes when the site is active again', async () => {
    mountFixture();
    const env = createFakeBridge(initialSettings(true));
    let url = ZHIHU_URL;
    const runtime = new ContentRuntime(
      requireSiteById('zhihu'),
      { onInvalidated: () => undefined },
      {
        bridge: env.bridge,
        document,
        getUrl: () => url,
      },
    );
    await runtime.start();
    expect(hiddenCount()).toBeGreaterThan(0);

    url = 'https://example.com/';
    window.dispatchEvent(new Event('popstate'));
    expect(hiddenCount()).toBe(0);

    url = 'https://www.zhihu.com/question/2';
    window.dispatchEvent(new Event('popstate'));
    await Promise.resolve();
    expect(hiddenCount()).toBeGreaterThan(0);
    expect(document.querySelectorAll('#wumen-style')).toHaveLength(1);

    runtime.dispose();
  });

  it('suspends on a cross-site proposal and resumes only at the supported committed URL', async () => {
    mountFixture();
    const env = createFakeBridge(initialSettings(true));
    const navigation = new EventTarget();
    Object.defineProperty(window, 'navigation', { configurable: true, value: navigation });
    const addSpy = vi.spyOn(navigation, 'addEventListener');
    const removeSpy = vi.spyOn(navigation, 'removeEventListener');

    try {
      const runtime = new ContentRuntime(
        requireSiteById('zhihu'),
        { onInvalidated: () => undefined },
        {
          bridge: env.bridge,
          document,
          getUrl: () => ZHIHU_URL,
        },
      );
      await runtime.start();
      expect(hiddenCount()).toBeGreaterThan(0);
      expect(addSpy.mock.calls.filter(([type]) => type === 'navigate')).toHaveLength(1);
      const baseline = getDiagnostics(env);
      const proposal = Object.assign(new Event('navigate'), {
        destination: { url: 'https://www.zhihu.com/search?q=proposed' },
      });
      navigation.dispatchEvent(proposal);
      expect(getDiagnostics(env).applyCount).toBe(baseline.applyCount);
      expect(getDiagnostics(env).corePerformance?.generation).toBe(1);

      const leave = new Event('navigate') as Event & { destination?: { url: string } };
      leave.destination = { url: 'https://example.com/' };
      navigation.dispatchEvent(leave);
      expect(hiddenCount()).toBe(0);
      expect(getDiagnostics(env).resourceCounters).toMatchObject({
        eventListeners: 10, // Bridge pair, four window events and four Navigation API events.
        pendingTasks: 0,
        pageContexts: 0,
      });
      await env.setEnabled('zhihu', false);
      await env.setEnabled('zhihu', true);
      expect(hiddenCount()).toBe(0);

      navigation.dispatchEvent(new Event('navigateerror'));
      expect(hiddenCount()).toBeGreaterThan(0);
      expect(getDiagnostics(env)).toMatchObject({
        url: ZHIHU_URL,
        corePerformance: { generation: 1, pageType: 'detail' },
      });

      navigation.dispatchEvent(leave);
      expect(hiddenCount()).toBe(0);
      const back = new Event('navigate') as Event & { destination?: { url: string } };
      back.destination = { url: 'https://www.zhihu.com/question/2' };
      navigation.dispatchEvent(back);
      await Promise.resolve();
      expect(hiddenCount()).toBeGreaterThan(0);
      expect(getDiagnostics(env).url).toBe(ZHIHU_URL);

      runtime.dispose();
      expect(removeSpy.mock.calls.filter(([type]) => type === 'navigate')).toHaveLength(1);
    } finally {
      delete (window as unknown as Record<string, unknown>).navigation;
    }
  });

  it('keeps the latest generation and its DOM after rapid committed routes', async () => {
    mountFixture();
    vi.useFakeTimers();
    const env = createFakeBridge(initialSettings(true));
    const navigation = new EventTarget();
    const originalNavigation = Object.getOwnPropertyDescriptor(window, 'navigation');
    Object.defineProperty(window, 'navigation', { configurable: true, value: navigation });
    let url = ZHIHU_URL;
    const runtime = new ContentRuntime(
      requireSiteById('zhihu'),
      {},
      {
        bridge: env.bridge,
        document,
        getUrl: () => url,
      },
    );

    try {
      await runtime.start();
      const commit = (next: string, event: string, target: EventTarget): void => {
        document.body.innerHTML = '<main><article class="RichText">正文内容</article></main>';
        url = next;
        target.dispatchEvent(new Event(event));
      };
      commit('https://www.zhihu.com/search?q=one', 'currententrychange', navigation);
      navigation.dispatchEvent(new Event('navigatesuccess')); // Same commit, not a new generation.
      commit('https://www.zhihu.com/hot', 'navigatesuccess', navigation);
      commit('https://www.zhihu.com/question/3#latest', 'hashchange', window);
      const latest = document.querySelector('.RichText');
      expect(latest?.hasAttribute('data-wumen-copy')).toBe(true);

      const committed = getDiagnostics(env);
      document.body.insertAdjacentHTML('beforeend', '<div data-ad="1">广告</div>');
      await vi.advanceTimersByTimeAsync(1500);

      expect(getDiagnostics(env)).toMatchObject({
        url: 'https://www.zhihu.com/question/3',
        applyCount: committed.applyCount + 1,
        corePerformance: { generation: 4, pageType: 'detail', legacyFallbackRuns: 1 },
        resourceCounters: { mutationObservers: 1, observerSubscriptions: 1, pageContexts: 1 },
      });
      expect(latest?.hasAttribute('data-wumen-copy')).toBe(true);
      expect(document.querySelector('[data-ad]')?.hasAttribute('data-wumen-hidden')).toBe(true);
      expect(document.querySelectorAll('#wumen-style')).toHaveLength(1);
    } finally {
      runtime.dispose();
      vi.useRealTimers();
      if (originalNavigation) Object.defineProperty(window, 'navigation', originalNavigation);
      else Reflect.deleteProperty(window, 'navigation');
    }
  });

  it('does not count route listeners on a document without a window', async () => {
    const env = createFakeBridge(initialSettings(false));
    const runtime = new ContentRuntime(
      requireSiteById('zhihu'),
      {},
      {
        bridge: env.bridge,
        document: document.implementation.createHTMLDocument(),
        getUrl: () => ZHIHU_URL,
      },
    );
    try {
      await runtime.start();
      expect(getDiagnostics(env).resourceCounters?.eventListeners).toBe(2);
    } finally {
      runtime.dispose();
    }
  });

  it('ignores site-disabled messages for other platforms', async () => {
    mountFixture();
    const env = createFakeBridge(initialSettings(true));
    const runtime = new ContentRuntime(
      requireSiteById('zhihu'),
      { onInvalidated: () => undefined },
      {
        bridge: env.bridge,
        document,
        getUrl: () => ZHIHU_URL,
      },
    );
    await runtime.start();

    expect(env.send({ type: 'wumen:site-disabled', siteId: 'bilibili' })).toEqual({
      ok: false,
      ignored: true,
    });
    expect(hiddenCount()).toBeGreaterThan(0);

    expect(env.send({ type: 'wumen:site-disabled', siteId: 'zhihu' })).toEqual({ ok: true });
    expect(hiddenCount()).toBe(0);
    expect(env.settingsListenerCount()).toBe(0);
  });
});

it('releases the page on cache entry and respects later settings on restoration', async () => {
  mountFixture();
  const env = createFakeBridge(initialSettings(true));
  const runtime = new ContentRuntime(
    requireSiteById('zhihu'),
    {},
    { bridge: env.bridge, document, getUrl: () => ZHIHU_URL },
  );
  await runtime.start();
  const transition = (name: string, persisted: boolean) =>
    window.dispatchEvent(new PageTransitionEvent(name, { persisted }));
  try {
    transition('pagehide', true);
    expect(hiddenCount()).toBe(0);
    expect(getDiagnostics(env).resourceCounters).toMatchObject({
      mutationObservers: 0,
      pageContexts: 0,
      ledgerEntries: 0,
    });
    await env.setEnabled('zhihu', false);
    transition('pageshow', true);
    await Promise.resolve();
    expect(hiddenCount()).toBe(0);
    await env.setEnabled('zhihu', true);
    expect(hiddenCount()).toBeGreaterThan(0);
    transition('pagehide', true);
    transition('pageshow', true);
    await vi.waitFor(() => expect(hiddenCount()).toBeGreaterThan(0));
    expect(getDiagnostics(env).resourceCounters?.mutationObservers).toBe(1);
    transition('pagehide', false);
    expect(env.messageListenerCount()).toBe(0);
    expect(hiddenCount()).toBe(0);
  } finally {
    runtime.dispose();
  }
});
