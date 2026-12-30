import { beforeEach, describe, expect, it } from 'vitest';
import { RestrictedView } from '@/core/gate-intelligence/restricted-view';

const HOST_SELECTOR = '[data-wumen-restricted]';

describe('RestrictedView', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.querySelectorAll(HOST_SELECTOR).forEach((node) => node.remove());
  });

  it('creates one full-screen host and renders the Chinese sentence', () => {
    const view = new RestrictedView(document, 'a', 'zh-CN');
    view.show('restricted.captcha');

    const hosts = document.querySelectorAll(HOST_SELECTOR);
    expect(hosts).toHaveLength(1);
    expect(hosts[0]?.id).toBe('wumen-restricted-a');
    expect(hosts[0]?.hasAttribute('hidden')).toBe(false);
    expect(view.currentText).toBe('该网站要求完成安全验证，当前内容暂不可访问。');
    expect(view.isShown).toBe(true);

    view.show('restricted.captcha');
    expect(document.querySelectorAll(HOST_SELECTOR)).toHaveLength(1);

    view.dispose();
  });

  it('updates the sentence when the gate type changes', () => {
    const view = new RestrictedView(document, 'b', 'zh-CN');
    view.show('restricted.authRequired');
    expect(view.currentText).toBe('该网站要求登录后访问，当前内容无法加载。');

    view.show('restricted.paywall');
    expect(view.currentText).toBe('该内容需要会员或付费权限，当前无法查看。');
    expect(document.querySelectorAll(HOST_SELECTOR)).toHaveLength(1);

    view.dispose();
  });

  it('recreates a removed shadow host with the same language and text, leaving focus alone', () => {
    const link = document.createElement('a');
    link.href = '/signin';
    document.body.append(link);
    link.focus();
    const view = new RestrictedView(document, 'spa', 'en-US');
    view.show('restricted.authRequired');
    document.querySelector(HOST_SELECTOR)?.remove();
    view.show('restricted.authRequired');
    const replacement = document.querySelector(HOST_SELECTOR);
    expect(replacement?.hasAttribute('hidden')).toBe(false);
    expect(replacement?.getAttribute('lang')).toBe('en');
    expect(replacement?.shadowRoot?.querySelector('p')?.textContent).toBe(
      'This site requires sign-in before the content can load.',
    );
    expect(document.activeElement).toBe(link);
    view.dispose();
  });

  it('removes the host on hide and dispose without touching the page', () => {
    document.body.innerHTML = '<main id="content">原文</main>';
    const view = new RestrictedView(document, 'c', 'zh-CN');
    view.show('restricted.guest');
    expect(document.getElementById('content')).not.toBeNull();

    view.hide();
    expect(document.querySelectorAll(HOST_SELECTOR)).toHaveLength(0);
    expect(document.getElementById('content')?.textContent).toBe('原文');

    view.show('restricted.guest');
    view.dispose();
    expect(document.querySelectorAll(HOST_SELECTOR)).toHaveLength(0);
    expect(document.getElementById('content')?.textContent).toBe('原文');
  });

  it('keeps instances isolated from each other', () => {
    const first = new RestrictedView(document, 'd1', 'zh-CN');
    const second = new RestrictedView(document, 'd2', 'zh-CN');
    first.show('restricted.captcha');
    second.show('restricted.riskControl');
    expect(document.querySelectorAll(HOST_SELECTOR)).toHaveLength(2);

    first.hide();
    expect(document.querySelectorAll(HOST_SELECTOR)).toHaveLength(1);
    expect(second.isShown).toBe(true);

    second.dispose();
  });

  it('isolates its own styles inside the shadow root', () => {
    const view = new RestrictedView(document, 'e', 'zh-CN');
    view.show('restricted.guest');
    const host = document.querySelector(HOST_SELECTOR) as HTMLElement | null;
    expect(host?.shadowRoot).not.toBeNull();
    expect(host?.shadowRoot?.querySelector('style')?.textContent).toContain('position: fixed');
    view.dispose();
  });

  it('never uses decoration in the rendered sentence layer', () => {
    const view = new RestrictedView(document, 'f', 'zh-CN');
    view.show('restricted.guest');
    const host = document.querySelector(HOST_SELECTOR) as HTMLElement | null;
    const paragraph = host?.shadowRoot?.querySelector('p');
    expect(paragraph?.children).toHaveLength(0);
    expect(paragraph?.textContent).toBe('该网站限制游客访问，当前内容无法加载。');
    view.dispose();
  });
});
