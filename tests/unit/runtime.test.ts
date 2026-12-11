import { describe, expect, it, vi } from 'vitest';
import {
  ContentRuntime,
  type ContentContextLike,
  type RuntimeBridge,
  type RuntimeMessageHandler,
} from '@/entrypoints/wumen.content/runtime';
import { getSiteSettings } from '@/core/settings';
import type { RuntimeMessage } from '@/shared/messages';
import { requireSiteById } from '@/shared/sites';
import type { SiteId, WumenSettings } from '@/shared/types';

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
  it('survives 25 pause/resume cycles without accumulating listeners or DOM state', async () => {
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

    const runtime = new ContentRuntime(requireSiteById('zhihu'), ctx, {
      bridge: env.bridge,
      document,
      getUrl: () => ZHIHU_URL,
    });
    await runtime.start();

    expect(hiddenCount()).toBeGreaterThan(0);
    expect(document.getElementById('answer')?.hasAttribute('data-wumen-copy')).toBe(true);
    expect(env.settingsListenerCount()).toBe(1);
    expect(env.messageListenerCount()).toBe(1);

    await runtime.start();
    expect(env.settingsListenerCount()).toBe(1);
    expect(env.messageListenerCount()).toBe(1);

    for (let cycle = 0; cycle < 25; cycle += 1) {
      await env.setEnabled('zhihu', false);
      expect(hiddenCount()).toBe(0);
      expect(document.getElementById('wumen-style')).toBeNull();

      await env.setEnabled('zhihu', true);
      await Promise.resolve();
      expect(hiddenCount()).toBeGreaterThan(0);
      expect(document.querySelectorAll('#wumen-style')).toHaveLength(1);
    }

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

  it('reacts to Navigation API navigate events using the destination URL', async () => {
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

      const leave = new Event('navigate') as Event & { destination?: { url: string } };
      leave.destination = { url: 'https://example.com/' };
      navigation.dispatchEvent(leave);
      expect(hiddenCount()).toBe(0);

      const back = new Event('navigate') as Event & { destination?: { url: string } };
      back.destination = { url: 'https://www.zhihu.com/question/2' };
      navigation.dispatchEvent(back);
      await Promise.resolve();
      expect(hiddenCount()).toBeGreaterThan(0);

      runtime.dispose();
      expect(removeSpy.mock.calls.filter(([type]) => type === 'navigate')).toHaveLength(1);
    } finally {
      delete (window as unknown as Record<string, unknown>).navigation;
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
