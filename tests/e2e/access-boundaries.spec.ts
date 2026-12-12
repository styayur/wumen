import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Page,
  type Worker,
} from '@playwright/test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { AdapterDiagnostics } from '../../src/shared/types';

// No E2E-only extension APIs. The same cases can run on an extracted production ZIP.
const extension = process.env.WUMEN_EXTENSION_PATH
  ? path.resolve(process.env.WUMEN_EXTENSION_PATH)
  : fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const gates = [
  {
    site: 'zhihu',
    url: 'https://www.zhihu.com/question/42',
    gate: 'paywall',
    label: '需要付费订阅',
    message: '该内容需要会员或付费权限，当前无法查看。',
    markup: '<div data-ad><div id="gate" class="paywall">需要付费订阅</div></div>',
    contentClass: 'RichText',
  },
  {
    site: 'rednote',
    url: 'https://www.rednote.com/zh/discovery/item/1234',
    gate: 'geo-restriction',
    label: '当前地区无法访问',
    message: '该内容受地区访问限制，当前无法查看。',
    markup:
      '<div class="sponsored">广告<section id="gate" class="region-limit">当前地区无法访问</section></div>',
    contentClass: 'note-content',
  },
] as const;

const frameUrl = 'https://weibo.com/u/42';
const parentUrl = 'https://www.zhihu.com/question/43';
const searchUrl = 'https://search.bilibili.com/all?keyword=fixture';

const documents = new Map<string, string>(gates.map((item) => [item.url, item.markup]));
documents.set(
  parentUrl,
  `<article class="RichText">父页面</article><iframe src="${frameUrl}" title="跨域内容"></iframe>`,
);
documents.set(frameUrl, '<div class="WB_text">嵌入的帖子</div><div class="wb-ad">广告</div>');
documents.set(
  searchUrl,
  `
<main class="search-page">
  <div class="bili-video-card" id="result"><a href="/video/BV1?ref=cm.bilibili.com">普通搜索结果</a></div>
  <div class="bili-video-card" id="second">第二个搜索结果</div>
  <div class="bili-video-card" id="third">第三个搜索结果</div>
  <div class="bili-video-card" id="ad"><a href="https://cm.bilibili.com/track">商业广告</a></div>
  <div class="feed-card bili-live-card" id="live">直播推荐</div>
  <div class="feed-card bili-live-card ad-report" id="preview">
    <div class="bpx-player-container"><video controls muted></video><label><input type="checkbox" checked>弹幕</label></div>
  </div>
</main>`,
);

interface ExtensionApi {
  storage: { local: { set(data: Record<string, unknown>): Promise<void>; clear(): Promise<void> } };
  tabs: {
    query(options: object): Promise<{ id?: number; url?: string }[]>;
    sendMessage(id: number, payload: object): Promise<{ diagnostics?: AdapterDiagnostics }>;
  };
}

let context: BrowserContext;
let worker: Worker;
let page: Page;

test.beforeAll(async () => {
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    locale: 'zh-CN',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  await context.route('**/*', async (route) => {
    const html = documents.get(route.request().url());
    if (html === undefined || route.request().resourceType() !== 'document') {
      await route.abort();
      return;
    }
    await route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html lang="zh-CN"><body>' + html + '</body></html>',
    });
  });
  worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent('serviceworker', { timeout: 20_000 }));
});
test.beforeEach(async () => {
  await worker.evaluate(() =>
    (globalThis as unknown as { chrome: ExtensionApi }).chrome.storage.local.clear(),
  );
  page = await context.newPage();
});
test.afterEach(async () => {
  await page?.close();
});
test.afterAll(async () => {
  await context?.close();
});

async function diagnostics(url: string) {
  return worker.evaluate(async (target) => {
    const api = (globalThis as unknown as { chrome: ExtensionApi }).chrome;
    const tab = (await api.tabs.query({})).find((item) => item.url === target);
    if (typeof tab?.id !== 'number') return null;
    try {
      return (await api.tabs.sendMessage(tab.id, { type: 'wumen:get-diagnostics' })).diagnostics;
    } catch {
      return null;
    }
  }, url);
}

async function enable(site: string, enabled: boolean) {
  await worker.evaluate(
    ({ site, enabled }) =>
      (globalThis as unknown as { chrome: ExtensionApi }).chrome.storage.local.set({
        'wumen.settings.v2': { schemaVersion: 2, sites: { [site]: { enabled } } },
      }),
    { site, enabled },
  );
}

for (const item of gates) {
  test(`${item.site} ${item.gate} preserves the native gate, pauses and recovers on new public content`, async () => {
    await page.goto(item.url);
    const host = page.locator('[data-wumen-restricted]');
    const gate = page.locator('#gate');
    await expect(host.getByRole('status')).toHaveText(item.message);
    await expect(gate).toBeVisible();
    await expect(gate).toHaveText(item.label);
    expect(
      await gate.evaluate(
        (node) => node.closest('[data-wumen-hidden],[data-wumen-gate-login]') === null,
      ),
    ).toBe(true);
    expect(await diagnostics(item.url)).toMatchObject({
      running: true,
      status: 'restricted',
      errors: [],
      gate: {
        gateType: item.gate,
        content: 'empty',
        confidence: 'high',
        policyAction: 'show-restricted',
        restrictedViewShown: true,
        recoveryAttempts: 0,
      },
    });
    await enable(item.site, false);
    await expect(host).toHaveCount(0);
    await expect(gate).toBeVisible();
    await expect(gate).toHaveText(item.label);
    await enable(item.site, true);
    await expect(host.getByRole('status')).toHaveText(item.message);
    // Only this local fixture changes content. The extension must respond
    // when the site itself replaces its gate with ordinary public content.
    await page.evaluate((className) => {
      const article = document.createElement('article');
      article.className = className;
      article.textContent = '这是网站后来正常加载的公开正文。'.repeat(10);
      document.body.replaceChildren(article);
    }, item.contentClass);
    await expect(host).toHaveCount(0);
    await expect(page.locator('article')).toBeVisible();
    await expect(page.locator('article')).toHaveAttribute('data-wumen-copy');
    await expect
      .poll(() => diagnostics(item.url))
      .toMatchObject({
        running: true,
        status: 'running',
        errors: [],
        gate: { gateType: 'none', content: 'ready', restrictedViewShown: false },
      });
  });
}

test('cross-origin child stays native even when its origin is supported in a top tab', async () => {
  await page.goto(parentUrl);
  await expect(page.locator('article')).toHaveAttribute('data-wumen-copy');
  const child = page.frameLocator('iframe');
  await expect(child.locator('.WB_text')).toHaveText('嵌入的帖子');
  const top = await context.newPage();
  try {
    await top.goto(frameUrl);
    await expect(top.locator('.WB_text')).toHaveAttribute('data-wumen-copy');
    await expect(top.locator('.wb-ad')).toHaveAttribute('data-wumen-hidden');
    await expect(top.locator('.wb-ad')).toBeHidden();
    await expect(child.locator('.wb-ad')).toBeVisible();
    await expect(
      child.locator('style[data-wumen-owner],[data-wumen-copy],[data-wumen-hidden]'),
    ).toHaveCount(0);
    expect((await diagnostics(parentUrl))?.siteId).toBe('zhihu');
    expect((await diagnostics(frameUrl))?.siteId).toBe('weibo');
  } finally {
    await top.close();
  }
});

test('Bilibili search filters ads and live recommendations while preserving native previews', async () => {
  await page.goto(searchUrl);
  await expect(page.locator('#ad')).toHaveAttribute(
    'data-wumen-hidden',
    /:bilibili-feed-ad-links$/,
  );
  await expect(page.locator('#ad')).toBeHidden();
  await expect(page.locator('#live')).toHaveAttribute('data-wumen-live-hidden', 'live');
  await expect(page.locator('#live')).toBeHidden();
  for (const selector of ['#result', '#second', '#third', '#preview video[controls]'])
    await expect(page.locator(selector)).toBeVisible();
  const danmaku = page.getByRole('checkbox', { name: '弹幕' });
  await expect(danmaku).toBeChecked();
  await danmaku.click();
  await expect(danmaku).not.toBeChecked();
  await expect
    .poll(() => diagnostics(searchUrl))
    .toMatchObject({
      running: true,
      errors: [],
      status: 'running',
      corePerformance: { pageType: 'search', pageState: 'ready' },
      gate: { content: 'ready' },
    });
  const link = page.locator('#result a');
  await link.evaluate((node) => node.setAttribute('href', '//cm.bilibili.com/track'));
  await expect(page.locator('#result')).toBeHidden();
  await link.evaluate((node) => node.setAttribute('href', '/video/BV2'));
  await expect(page.locator('#result')).toBeVisible();
  await expect(danmaku).not.toBeChecked();
  await expect(page.locator('#preview video[controls]')).toBeVisible();
  await enable('bilibili', false);
  await expect(page.locator('#ad')).toBeVisible();
  await expect(page.locator('#live')).toBeVisible();
  await expect(danmaku).not.toBeChecked();
});
