import { describe, expect, it, vi } from 'vitest';
import { BaseAdapter } from '@/core/adapter-manager';
import { requireSiteById } from '@/shared/sites';
import { allFeatures, makeRule } from '../helpers';

const site = requireSiteById('zhihu');

function createAdapter(url = 'https://www.zhihu.com/question/1?utm=x') {
  return new BaseAdapter(site, [makeRule({ selector: '.login-popup', action: 'removeOverlay' })], {
    document,
    features: allFeatures(),
    getUrl: () => url,
  });
}

describe('BaseAdapter', () => {
  it('matches its own domains only', () => {
    const adapter = createAdapter();
    expect(adapter.match('https://www.zhihu.com/question/1')).toBe(true);
    expect(adapter.match('https://zhihu.com/')).toBe(false);
    expect(adapter.match('https://zhuanlan.zhihu.com/p/2')).toBe(true);
    expect(adapter.match('https://login.zhihu.com/')).toBe(false);
    expect(adapter.match('https://api.zhihu.com/')).toBe(false);
    expect(adapter.match('ftp://www.zhihu.com/')).toBe(false);
    expect(adapter.match('/question/2')).toBe(true);
    expect(adapter.match('https://www.bilibili.com/video/BV1')).toBe(false);
    expect(adapter.match('https://example.com/')).toBe(false);
  });

  it('applies rules on initialize and exposes diagnostics', async () => {
    document.body.innerHTML = '<div class="login-popup"></div>';
    const adapter = createAdapter();
    await adapter.initialize();

    expect(document.querySelector('.login-popup')?.hasAttribute('data-wumen-hidden')).toBe(true);
    const diagnostics = adapter.getDiagnostics();
    expect(diagnostics).toMatchObject({
      siteId: 'zhihu',
      adapterVersion: '0.4.0',
      running: true,
      observerActive: true,
      applyCount: 1,
      url: 'https://www.zhihu.com/question/1',
    });

    adapter.dispose();
    expect(document.querySelector('.login-popup')?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(adapter.getDiagnostics().running).toBe(false);
  });

  it('re-applies rules for dynamically inserted content', async () => {
    document.body.innerHTML = '';
    const adapter = createAdapter();
    await adapter.initialize();

    const popup = document.createElement('div');
    popup.className = 'login-popup';
    document.body.appendChild(popup);

    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(popup.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(adapter.getDiagnostics().applyCount).toBeGreaterThanOrEqual(2);
    adapter.dispose();
  });

  it('coalesces the first body batch immediately and throttles subsequent inserts', async () => {
    vi.useFakeTimers();
    const readyState = vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    const adapter = createAdapter();
    try {
      await adapter.initialize();
      document.body.innerHTML = '<div class="login-popup"></div>';
      await vi.advanceTimersByTimeAsync(1);
      expect(document.querySelector('[data-wumen-hidden]')).not.toBeNull();
      const count = adapter.getDiagnostics().applyCount;
      for (let i = 0; i < 6; i++) document.body.append(document.createElement('p'));
      await vi.advanceTimersByTimeAsync(80);
      expect(adapter.getDiagnostics().applyCount).toBe(count);
      await vi.advanceTimersByTimeAsync(50);
      expect(adapter.getDiagnostics().applyCount).toBe(count + 1);
    } finally {
      adapter.dispose();
      readyState.mockRestore();
      vi.useRealTimers();
    }
  });

  it('does not start twice', async () => {
    document.body.innerHTML = '<div class="login-popup"></div>';
    const adapter = createAdapter();
    await adapter.initialize();
    await adapter.initialize();
    expect(adapter.getDiagnostics().applyCount).toBe(1);
    adapter.dispose();
  });

  it('stops modifying the DOM after dispose', async () => {
    document.body.innerHTML = '<div class="login-popup"></div>';
    const adapter = createAdapter();
    await adapter.initialize();
    adapter.dispose();

    const popup = document.createElement('div');
    popup.className = 'login-popup';
    document.body.appendChild(popup);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(popup.hasAttribute('data-wumen-hidden')).toBe(false);
  });
});
