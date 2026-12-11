import { describe, expect, it } from 'vitest';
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
    expect(adapter.match('https://zhihu.com/')).toBe(true);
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
      adapterVersion: '0.3.0',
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
