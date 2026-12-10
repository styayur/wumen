import { expect, test, chromium, type BrowserContext, type Worker } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const EXTENSION_PATH = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const FIXTURES = fileURLToPath(new URL('../fixtures', import.meta.url));
const SCREENSHOTS = fileURLToPath(new URL('../../docs/testing/screenshots', import.meta.url));

const STORAGE_KEY = 'wumen.settings.v1';

const zhihuHtml = readFileSync(path.join(FIXTURES, 'zhihu.html'), 'utf8');
const xiaohongshuHtml = readFileSync(path.join(FIXTURES, 'xiaohongshu.html'), 'utf8');

interface ChromeLike {
  storage: {
    local: {
      get(key: string): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
      clear(): Promise<void>;
    };
  };
  tabs: {
    query(query: Record<string, unknown>): Promise<Array<{ id?: number; url?: string }>>;
    sendMessage(tabId: number, message: unknown): Promise<unknown>;
  };
}

interface DiagnosticsShape {
  ok?: boolean;
  diagnostics?: {
    siteId: string;
    running: boolean;
    observerActive: boolean;
    applyCount: number;
    url: string;
    errors: string[];
  };
}

let context: BrowserContext;
let worker: Worker;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    locale: 'zh-CN',
    args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
  });

  worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent('serviceworker', { timeout: 20_000 }));

  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      await route.continue();
      return;
    }
    if (url.hostname === 'www.zhihu.com' || url.hostname === 'zhihu.com') {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: zhihuHtml,
      });
      return;
    }
    if (url.hostname === 'www.xiaohongshu.com' || url.hostname === 'xiaohongshu.com') {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: xiaohongshuHtml,
      });
      return;
    }
    await route.abort();
  });
});

test.afterAll(async () => {
  await context?.close();
});

test.beforeEach(async () => {
  await clearStorage();
});

async function clearStorage(): Promise<void> {
  await worker.evaluate(async () => {
    const api = (globalThis as unknown as { chrome: ChromeLike }).chrome;
    await api.storage.local.clear();
  });
}

async function setSiteEnabled(siteId: string, enabled: boolean): Promise<void> {
  await worker.evaluate(
    async ({ siteId, enabled, key }) => {
      const api = (globalThis as unknown as { chrome: ChromeLike }).chrome;
      const stored = await api.storage.local.get(key);
      const settings = (stored[key] ?? { schemaVersion: 1, sites: {} }) as {
        schemaVersion: number;
        sites: Record<string, { enabled: boolean; features?: Record<string, boolean> }>;
      };
      settings.sites[siteId] = { ...settings.sites[siteId], enabled };
      await api.storage.local.set({ [key]: settings });
    },
    { siteId, enabled, key: STORAGE_KEY },
  );
}

async function readSiteEnabled(siteId: string): Promise<boolean | undefined> {
  return (await worker.evaluate(
    async ({ key, siteId }) => {
      const api = (globalThis as unknown as { chrome: ChromeLike }).chrome;
      const stored = await api.storage.local.get(key);
      const settings = stored[key] as { sites?: Record<string, { enabled?: boolean }> } | undefined;
      return settings?.sites?.[siteId]?.enabled;
    },
    { key: STORAGE_KEY, siteId },
  )) as boolean | undefined;
}

async function sendRuntimeMessage(message: unknown): Promise<unknown> {
  const extensionId = new URL(worker.url()).host;
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  const response = await page.evaluate(async (payload) => {
    const api = (
      globalThis as unknown as {
        chrome: { runtime: { sendMessage(message: unknown): Promise<unknown> } };
      }
    ).chrome;
    return api.runtime.sendMessage(payload);
  }, message);
  await page.close();
  return response;
}

async function simulateExternalPermissionRemoval(siteId: string): Promise<unknown> {
  return sendRuntimeMessage({ type: 'wumen:e2e-simulate-permission-removal', siteId });
}

async function findTabId(prefix: string): Promise<number | null> {
  return (await worker.evaluate(async (urlPrefix) => {
    const api = (globalThis as unknown as { chrome: ChromeLike }).chrome;
    const tabs = await api.tabs.query({});
    const tab = tabs.find((candidate) => (candidate.url ?? '').startsWith(urlPrefix));
    return typeof tab?.id === 'number' ? tab.id : null;
  }, prefix)) as number | null;
}

async function readDiagnostics(): Promise<DiagnosticsShape | null> {
  return (await worker.evaluate(async () => {
    const api = (globalThis as unknown as { chrome: ChromeLike }).chrome;
    const tabs = await api.tabs.query({});
    const tab = tabs.find((candidate) =>
      (candidate.url ?? '').startsWith('https://www.zhihu.com/'),
    );
    if (typeof tab?.id !== 'number') {
      return null;
    }
    return api.tabs.sendMessage(tab.id, { type: 'wumen:get-diagnostics' });
  })) as DiagnosticsShape | null;
}

test('zhihu: removes the login wall, keeps content and reacts to dynamic overlays', async () => {
  const page = await context.newPage();
  await page.goto('https://www.zhihu.com/question/1?token=secret#answer');

  await expect(page.locator('.signFlowModal')).toHaveAttribute(
    'data-wumen-hidden',
    'zhihu-login-modal',
  );
  await expect(page.locator('.Modal-backdrop')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('.AppDownloadButton')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('[data-ad]')).toHaveAttribute('data-wumen-hidden');

  await expect(page.locator('.sponsored').first()).not.toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('.sponsored').nth(1)).toHaveAttribute('data-wumen-hidden');

  const article = page.locator('#answer-body');
  await expect(article).toBeVisible();
  await expect(article).toHaveAttribute('data-wumen-copy', '');
  await expect(article).toContainText('登录弹窗不应遮挡这段内容');

  await page.evaluate(() => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div class="signFlowModal" id="late-modal">late</div>',
    );
  });
  await expect(page.locator('#late-modal')).toHaveAttribute('data-wumen-hidden');

  await expect
    .poll(async () => (await readDiagnostics())?.diagnostics?.running, { timeout: 10_000 })
    .toBe(true);
  const diagnostics = await readDiagnostics();
  expect(diagnostics?.diagnostics?.url).toBe('https://www.zhihu.com/question/1');
  expect(diagnostics?.diagnostics?.url).not.toContain('token=secret');
  expect(diagnostics?.diagnostics?.applyCount ?? 0).toBeGreaterThanOrEqual(1);
  expect(diagnostics?.diagnostics?.errors).toEqual([]);

  mkdirSync(SCREENSHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOTS, 'automated-zhihu.png'), fullPage: true });

  await setSiteEnabled('zhihu', false);
  await expect(page.locator('[data-wumen-hidden]')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator('#wumen-style')).toHaveCount(0);
  await expect(page.locator('.signFlowModal').first()).not.toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#late-modal')).not.toHaveAttribute('data-wumen-hidden');
  await page.close();
});

test('xiaohongshu: removes login container and restores note copy on a fresh profile', async () => {
  const page = await context.newPage();
  await page.goto('https://www.xiaohongshu.com/explore/abc123');

  await expect(page.locator('.login-container')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('.reds-mask')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('.download-app')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#note-body')).toHaveAttribute('data-wumen-copy', '');
  await expect(page.locator('#note-body')).toContainText('用于自动化验收的笔记正文');
  await page.close();
});

test('permission removal disposes every zhihu tab and leaves xiaohongshu running', async () => {
  const first = await context.newPage();
  const second = await context.newPage();
  const other = await context.newPage();

  await first.goto('https://www.zhihu.com/question/1');
  await second.goto('https://www.zhihu.com/question/2');
  await other.goto('https://www.xiaohongshu.com/explore/abc123');

  await expect(first.locator('.signFlowModal')).toHaveAttribute(
    'data-wumen-hidden',
    'zhihu-login-modal',
  );
  await expect(second.locator('.signFlowModal')).toHaveAttribute(
    'data-wumen-hidden',
    'zhihu-login-modal',
  );
  await expect(other.locator('.login-container')).toHaveAttribute('data-wumen-hidden');

  const response = await simulateExternalPermissionRemoval('zhihu');
  expect(response).toMatchObject({ ok: true, disabled: ['zhihu'] });

  await expect(first.locator('[data-wumen-hidden]')).toHaveCount(0, { timeout: 10_000 });
  await expect(second.locator('[data-wumen-hidden]')).toHaveCount(0, { timeout: 10_000 });
  await expect(first.locator('#wumen-style')).toHaveCount(0);
  await expect(second.locator('#wumen-style')).toHaveCount(0);
  await expect(other.locator('.login-container')).toHaveAttribute('data-wumen-hidden');
  await expect(other.locator('#wumen-style')).toHaveCount(1);

  expect(await readSiteEnabled('zhihu')).toBe(false);

  const reloaded = await context.newPage();
  await reloaded.goto('https://www.zhihu.com/question/3');
  await reloaded.waitForTimeout(300);
  await expect(reloaded.locator('[data-wumen-hidden]')).toHaveCount(0);

  await setSiteEnabled('zhihu', true);
  await expect(reloaded.locator('.signFlowModal')).toHaveAttribute(
    'data-wumen-hidden',
    'zhihu-login-modal',
  );

  await Promise.all([first.close(), second.close(), other.close(), reloaded.close()]);
});

test('popup pause disposes, and resume re-injects a single runtime', async () => {
  const page = await context.newPage();
  await page.goto('https://www.zhihu.com/question/1');
  await expect(page.locator('.signFlowModal')).toHaveAttribute(
    'data-wumen-hidden',
    'zhihu-login-modal',
  );

  const tabId = await findTabId('https://www.zhihu.com/');
  expect(tabId).not.toBeNull();

  await setSiteEnabled('zhihu', false);
  const disabled = await sendRuntimeMessage({ type: 'wumen:disable-site', siteId: 'zhihu', tabId });
  expect(disabled).toMatchObject({ ok: true });
  await expect(page.locator('[data-wumen-hidden]')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator('#wumen-style')).toHaveCount(0);

  await setSiteEnabled('zhihu', true);
  const enabled = await sendRuntimeMessage({ type: 'wumen:enable-site', siteId: 'zhihu', tabId });
  expect(enabled).toMatchObject({ ok: true });

  await expect(page.locator('.signFlowModal')).toHaveAttribute(
    'data-wumen-hidden',
    'zhihu-login-modal',
  );
  await expect(page.locator('#wumen-style')).toHaveCount(1);

  await page.evaluate(() => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div class="signFlowModal" id="resume-modal">resume</div>',
    );
  });
  await expect(page.locator('#resume-modal')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#wumen-style')).toHaveCount(1);

  const diagnostics = await readDiagnostics();
  expect(diagnostics?.diagnostics?.running).toBe(true);
  expect(diagnostics?.diagnostics?.errors).toEqual([]);

  await page.close();
});

test('zhihu survives 20 consecutive pause and resume cycles', async () => {
  const page = await context.newPage();
  await page.goto('https://www.zhihu.com/question/1');
  await expect(page.locator('.signFlowModal')).toHaveAttribute(
    'data-wumen-hidden',
    'zhihu-login-modal',
  );

  for (let cycle = 0; cycle < 20; cycle += 1) {
    await setSiteEnabled('zhihu', false);
    await page.waitForTimeout(60);
    await setSiteEnabled('zhihu', true);
    await page.waitForTimeout(60);
  }

  await expect(page.locator('#wumen-style')).toHaveCount(1);
  await expect(page.locator('.signFlowModal')).toHaveAttribute(
    'data-wumen-hidden',
    'zhihu-login-modal',
  );

  await setSiteEnabled('zhihu', false);
  await expect(page.locator('[data-wumen-hidden]')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator('#wumen-style')).toHaveCount(0);

  await setSiteEnabled('zhihu', true);
  await expect(page.locator('.signFlowModal')).toHaveAttribute(
    'data-wumen-hidden',
    'zhihu-login-modal',
  );
  await expect(page.locator('#wumen-style')).toHaveCount(1);

  const diagnostics = await readDiagnostics();
  expect(diagnostics?.diagnostics?.running).toBe(true);
  expect(diagnostics?.diagnostics?.observerActive).toBe(true);
  expect(diagnostics?.diagnostics?.errors).toEqual([]);

  await page.close();
});

test('popup: renders the minimal UI and the information center', async () => {
  const extensionId = new URL(worker.url()).host;
  const page = await context.newPage();
  await page.setViewportSize({ width: 340, height: 640 });

  // Present the popup as if a supported site tab were active. Only the browser
  // APIs are stubbed; the UI itself runs from the built bundle.
  await page.addInitScript(() => {
    const api = (
      globalThis as unknown as {
        chrome: {
          tabs: { query: () => Promise<Array<{ id: number; url: string }>> };
          permissions: {
            contains: () => Promise<boolean>;
            remove: () => Promise<boolean>;
          };
          runtime: { sendMessage: () => Promise<unknown> };
        };
      }
    ).chrome;
    api.tabs.query = async () => [{ id: 1, url: 'https://www.zhihu.com/question/1?token=secret' }];
    api.permissions.contains = async () => true;
    api.permissions.remove = async () => true;
    api.runtime.sendMessage = async () => ({
      ok: true,
      diagnostics: {
        siteId: 'zhihu',
        adapterVersion: '0.1.0',
        running: true,
        observerActive: true,
        lastRunAt: '2026-12-10T00:00:00.000Z',
        applyCount: 3,
        ruleStats: [{ ruleId: 'zhihu-login-modal', matched: 1 }],
        errors: [],
        url: 'https://www.zhihu.com/question/1',
      },
    });
  });

  await page.goto(`chrome-extension://${extensionId}/popup.html`);

  await expect(page.locator('.brand-name')).toHaveText('Wumen');
  await expect(page.locator('.footer')).toHaveText('本地运行 · 无浏览记录上传');
  await expect(page.locator('.site-name')).toHaveText('知乎');
  await expect(page.locator('.status')).toContainText('已为当前网站启用增强');
  await expect(page.locator('button.primary')).toHaveText('暂停增强');

  const bodyBox = await page.locator('body').boundingBox();
  expect(bodyBox?.width).toBe(340);

  mkdirSync(SCREENSHOTS, { recursive: true });
  await page.screenshot({
    path: path.join(SCREENSHOTS, 'automated-popup-main.png'),
    clip: { x: 0, y: 0, width: 340, height: 250 },
  });

  await page.locator('.info-button').click();
  const info = page.locator('.info');
  await expect(info).toBeVisible();

  const summaries = page.locator('.info summary');
  await expect(summaries).toHaveCount(7);
  await expect(summaries).toHaveText([
    '当前网站',
    '功能设置',
    '权限说明',
    '规则说明',
    '隐私说明',
    '故障诊断',
    '项目信息',
  ]);

  await page.locator('.info summary', { hasText: '项目信息' }).click();
  await expect(info.getByText('AGPL-3.0-only', { exact: true })).toBeVisible();
  await expect(info.getByText('0.2.0', { exact: true }).last()).toBeVisible();

  await page.screenshot({ path: path.join(SCREENSHOTS, 'automated-popup.png'), fullPage: true });

  await page.locator('.back-button').click();
  await expect(info).toHaveCount(0);

  await page.locator('.info-button').click();
  await page.locator('.info summary', { hasText: '权限说明' }).click();
  await page.getByRole('button', { name: '撤销当前网站权限' }).click();
  await expect(page.locator('.info .notice')).toHaveText('已撤销权限。刷新页面后完全恢复原状。');
  expect(await readSiteEnabled('zhihu')).toBe(false);

  await page.close();
});
