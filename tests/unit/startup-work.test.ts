import { afterEach, expect, it, vi } from 'vitest';
import { BaseAdapter } from '@/core/adapter-manager';
import { inspectContent } from '@/core/content';
import { resolvePageContext } from '@/core/page-context';
import { requireSiteById } from '@/shared/sites';
import { createAdapterForSite } from '@/adapters';
import { allFeatures, makeRule } from '../helpers';

const site = requireSiteById('zhihu');
const getUrl = () => 'https://www.zhihu.com/question/1';
const env = () => ({ document, features: allFeatures({ continuity: false }), getUrl });
const marker = 'data-wumen-hidden';
const testAdapter = () => new BaseAdapter(site, [makeRule({ selector: '.late' })], env());

afterEach(() => {
  vi.useRealTimers();
});

it('validates each legacy rule once at adapter registration and still rejects bad input', () => {
  const parse = vi.spyOn(DocumentFragment.prototype, 'querySelector');
  const adapter = new BaseAdapter(
    site,
    [
      makeRule({ selector: '.safe' }),
      makeRule({ id: 'invalid', selector: '???' }),
      makeRule({ selector: '.duplicate' }),
    ],
    env(),
  );
  try {
    expect(parse.mock.calls.filter(([selector]) => selector === '.safe')).toHaveLength(1);
    expect(adapter.getDiagnostics().degradations).toMatchObject([
      {
        ruleId: 'invalid',
        kind: 'safety',
        reason: expect.stringContaining('invalid CSS selector'),
      },
      { ruleId: 'test-rule', kind: 'safety', reason: expect.stringContaining('Duplicate') },
    ]);
  } finally {
    adapter.dispose();
  }
});

it('resolves a known article without scanning the body for a fallback root', () => {
  document.body.innerHTML = '<main><article class="RichText">public</article></main>';
  const query = vi.spyOn(document.body, 'querySelector');
  expect(resolvePageContext(document, site.id, getUrl(), 1).root).toBe(
    document.querySelector('main'),
  );
  expect(query).not.toHaveBeenCalledWith('main, [role="main"]');
  document.body.innerHTML = '<main><article>unknown layout</article></main>';
  expect(resolvePageContext(document, site.id, getUrl(), 2).content).toBe(
    document.querySelector('article'),
  );
});

it('reads each shared ancestor style once per report and drops the cache before the next report', () => {
  document.body.innerHTML =
    '<main><article class="RichText">public</article><div class="AuthorInfo-name">author</div><div class="Comments-container"><div class="CommentItem">comment</div></div></main>';
  const main = document.querySelector('main')!;
  const style = vi.spyOn(window, 'getComputedStyle');
  const report = () => inspectContent(document, site, 'detail').regions;
  expect(report()).toMatchObject({ body: 'AVAILABLE', author: 'AVAILABLE', comments: 'AVAILABLE' });
  expect(style.mock.calls.filter(([node]) => node === main)).toHaveLength(1);
  main.style.display = 'none';
  expect(report()).toMatchObject({ body: 'UNKNOWN', author: 'UNKNOWN', comments: 'UNKNOWN' });
  main.style.removeProperty('display');
  expect(report().comments).toBe('AVAILABLE');
});

it('does not rewrite stable gate promo ownership and repairs a lost marker', async () => {
  document.body.innerHTML =
    '<article class="RichText">公开回答</article><div class="AppDownloadButton" style="display:block!important">打开知乎 App</div>';
  const adapter = createAdapterForSite('zhihu', env())!;
  const promo = document.querySelector('.AppDownloadButton')!;
  const attribute = 'data-wumen-gate-promo';
  try {
    await adapter.initialize();
    const owner = promo.getAttribute(attribute);
    expect(owner).toBeTruthy();
    const write = vi.spyOn(promo, 'setAttribute');
    adapter.applyRules();
    expect(write).not.toHaveBeenCalledWith(attribute, owner);
    promo.removeAttribute(attribute);
    adapter.applyRules();
    expect(promo.getAttribute(attribute)).toBe(owner);
  } finally {
    adapter.dispose();
  }
});

it.each([
  [true, true],
  [true, false],
  [false, true],
  [false, false],
])(
  'flushes parser changes once (existing shell: %s, observer before DOMContentLoaded: %s)',
  async (shell, delivered) => {
    vi.useFakeTimers();
    const ready = vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    if (shell) document.body.append(document.createElement('nav'));
    const adapter = testAdapter();
    try {
      await adapter.initialize();
      if (!shell) {
        document.body.append(document.createElement('nav'));
        await vi.advanceTimersByTimeAsync(1);
      }
      const before = adapter.getDiagnostics().applyCount;
      document.body.insertAdjacentHTML(
        'beforeend',
        '<article class="RichText">public</article><div class="late"></div>',
      );
      if (delivered) await vi.advanceTimersByTimeAsync(1);
      const target = document.querySelector('.late')!;
      expect(target.hasAttribute(marker)).toBe(false);
      ready.mockReturnValue('interactive');
      document.dispatchEvent(new Event('DOMContentLoaded'));
      await vi.advanceTimersByTimeAsync(3);
      expect(target.hasAttribute(marker)).toBe(true);
      expect(adapter.getDiagnostics().applyCount).toBe(before + 1);
      await vi.advanceTimersByTimeAsync(130);
      expect(adapter.getDiagnostics().applyCount).toBe(before + 1);
      document.body.append(document.createElement('p'));
      await vi.advanceTimersByTimeAsync(1);
      document.dispatchEvent(new Event('DOMContentLoaded'));
      await vi.advanceTimersByTimeAsync(80);
      expect(adapter.getDiagnostics().applyCount).toBe(before + 1);
      await vi.advanceTimersByTimeAsync(50);
      expect(adapter.getDiagnostics().applyCount).toBe(before + 2);
    } finally {
      adapter.dispose();
    }
  },
);

it('does no extra scan when the parser has no pending work and releases the ready listener on disposal', async () => {
  vi.useFakeTimers();
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
  const adapter = testAdapter();
  await adapter.initialize();
  const listeners = adapter.getDiagnostics().resourceCounters?.eventListeners;
  document.dispatchEvent(new Event('DOMContentLoaded'));
  await vi.advanceTimersByTimeAsync(1);
  expect(adapter.getDiagnostics().applyCount).toBe(1);
  expect(adapter.getDiagnostics().resourceCounters?.eventListeners).toBe(listeners! - 1);
  adapter.changeRoute('https://www.zhihu.com/question/2');
  adapter.dispose();
  document.dispatchEvent(new Event('DOMContentLoaded'));
  await vi.advanceTimersByTimeAsync(130);
  expect(adapter.getDiagnostics().resourceCounters?.eventListeners).toBe(0);
});
