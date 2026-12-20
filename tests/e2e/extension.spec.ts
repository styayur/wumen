import {
  expect,
  test,
  chromium,
  type BrowserContext,
  type Page,
  type Worker,
} from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const releaseVersion: string = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
).version;
const EXTENSION_PATH = fileURLToPath(new URL('../../.output/chrome-mv3', import.meta.url));
const FIXTURES = fileURLToPath(new URL('../fixtures', import.meta.url));
const SCREENSHOTS = fileURLToPath(new URL('../../.cache/alpha2-screenshots', import.meta.url));

const STORAGE_KEY = 'wumen.settings.v2';
const LEGACY_STORAGE_KEY = 'wumen.settings.v1';

// Engine-written attribute values carry the runtime instance id
// (`w<counter>-<time>:<ruleId>` for hidden, bare `w<counter>-<time>` for copy).
const ENGINE_HIDDEN_VALUE = /^w[0-9a-z]+-[0-9a-z]+:/;
const ENGINE_COPY_VALUE = /^w[0-9a-z]+-[0-9a-z]+$/;

const zhihuHtml = readFileSync(path.join(FIXTURES, 'zhihu.html'), 'utf8');
const zhihuRestrictedHtml = readFileSync(path.join(FIXTURES, 'zhihu-restricted.html'), 'utf8');
const xiaohongshuHtml = readFileSync(path.join(FIXTURES, 'xiaohongshu.html'), 'utf8');
const bilibiliHtml = readFileSync(path.join(FIXTURES, 'bilibili.html'), 'utf8');
const rednoteHtml = readFileSync(path.join(FIXTURES, 'rednote.html'), 'utf8');
const rednoteRestrictedHtml = readFileSync(path.join(FIXTURES, 'rednote-restricted.html'), 'utf8');
const rednoteRiskHtml = readFileSync(path.join(FIXTURES, 'rednote-risk.html'), 'utf8');
const rednoteFeedHtml = readFileSync(path.join(FIXTURES, 'rednote-feed.html'), 'utf8');
const rednoteZhFeedHtml = readFileSync(path.join(FIXTURES, 'rednote-zh-feed.html'), 'utf8');
const rednoteZhDetailHtml = readFileSync(path.join(FIXTURES, 'rednote-zh-detail.html'), 'utf8');
const douyinHtml = readFileSync(path.join(FIXTURES, 'douyin.html'), 'utf8');
const douyinPlayerHtml = readFileSync(path.join(FIXTURES, 'douyin-player.html'), 'utf8');
const bilibiliFeedHtml = readFileSync(path.join(FIXTURES, 'bilibili-feed.html'), 'utf8');
const weiboHtml = readFileSync(path.join(FIXTURES, 'weibo.html'), 'utf8');

const ZHIHU_URL = 'https://www.zhihu.com/question/1';
const XIAOHONGSHU_URL = 'https://www.xiaohongshu.com/explore/abc123';
const BILIBILI_URL = 'https://www.bilibili.com/video/BV1xx411c7mD';
const BILIBILI_FEED_URL = 'https://www.bilibili.com/';
const REDNOTE_URL = 'https://www.rednote.com/explore/abc123';
const REDNOTE_ZH_URL = 'https://www.rednote.com/zh';
const REDNOTE_ZH_DETAIL_URL = 'https://www.rednote.com/zh/discovery/item/6688aabbccdd';
const REDNOTE_CAPTCHA_URL = 'https://www.rednote.com/website-login/captcha?redirectPath=%2Fexplore';
const REDNOTE_RISK_URL = 'https://www.rednote.com/explore/limited';
const REDNOTE_FEED_URL = 'https://www.rednote.com/explore';
const DOUYIN_URL = 'https://www.douyin.com/video/1';
const DOUYIN_PLAYER_URL = 'https://www.douyin.com/jingxuan?modal_id=7710845137894608147';
const WEIBO_URL = 'https://weibo.com/u/1';

interface ChromeLike {
  storage: {
    local: {
      get(keys: string | string[]): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
      clear(): Promise<void>;
    };
  };
  tabs: {
    query(query: Record<string, unknown>): Promise<Array<{ id?: number; url?: string }>>;
    sendMessage(tabId: number, message: unknown): Promise<unknown>;
  };
  runtime: { sendMessage(message: unknown): Promise<unknown> };
  permissions: { contains(permissions: { origins: string[] }): Promise<boolean> };
}

interface StoredSite {
  enabled: boolean;
  features: Record<string, boolean>;
}

interface StoredSettings {
  schemaVersion: number;
  sites: Record<string, StoredSite>;
}

interface DiagnosticsShape {
  ok?: boolean;
  diagnostics?: {
    siteId: string;
    player?: { enabled: boolean; danmaku: string; immersive: string };
    running: boolean;
    observerActive: boolean;
    applyCount: number;
    url: string;
    status: string;
    statusReason: string | null;
    errors: string[];
    page: { contentDetected: boolean; loginWallVisible: boolean };
    gate: {
      phase: string;
      gateType: string;
      content: string;
      confidence: string;
      pageType: string;
      policyAction: string;
      restrictedViewShown: boolean;
      userInitiated: boolean;
      recoveryAttempts: number;
    } | null;
    degradations: unknown[];
    performance: { totalRuns: number; p50Ms: number; p95Ms: number };
  };
}

const DEFAULT_FEATURES = {
  'login-wall': true,
  ads: true,
  'app-prompt': true,
  copy: true,
  video: true,
  recommend: false,
  live: true,
  player: true,
};

const RUNNING_DIAGNOSTICS = {
  siteId: 'zhihu',
  adapterVersion: '0.4.0',
  running: true,
  observerActive: true,
  lastRunAt: '2026-12-10T00:00:00.000Z',
  applyCount: 5,
  ruleStats: [{ ruleId: 'zhihu-login-modal', matched: 1 }],
  errors: [],
  url: ZHIHU_URL,
  status: 'running',
  statusReason: null,
  page: { contentDetected: true, loginWallVisible: false, restrictionSignal: null },
  degradations: [],
  performance: {
    totalRuns: 3,
    selectorScans: 30,
    lastRunMs: 2,
    p50Ms: 1,
    p95Ms: 3,
    maxMs: 5,
    ruleTimings: [],
  },
};

let context: BrowserContext;
let worker: Worker;
let extensionId: string;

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
  extensionId = new URL(worker.url()).host;

  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      await route.continue();
      return;
    }
    if (url.hostname === 'www.zhihu.com' || url.hostname === 'zhihu.com') {
      const restricted =
        url.pathname.startsWith('/signin') || url.pathname.startsWith('/restricted');
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: restricted ? zhihuRestrictedHtml : zhihuHtml,
      });
      return;
    }
    if (
      url.hostname === 'www.xiaohongshu.com' ||
      url.hostname === 'xiaohongshu.com' ||
      url.hostname.endsWith('.xiaohongshu.com')
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: xiaohongshuHtml,
      });
      return;
    }
    if (
      url.hostname === 'www.bilibili.com' ||
      url.hostname === 'bilibili.com' ||
      url.hostname.endsWith('.bilibili.com')
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: url.pathname === '/' ? bilibiliFeedHtml : bilibiliHtml,
      });
      return;
    }
    if (url.hostname === 'rednote.com' || url.hostname === 'www.rednote.com') {
      let body = rednoteHtml;
      if (url.pathname.startsWith('/website-login')) {
        body = rednoteRestrictedHtml;
      } else if (url.pathname === '/explore/limited') {
        body = rednoteRiskHtml;
      } else if (url.pathname.startsWith('/zh/discovery/item/')) {
        body = rednoteZhDetailHtml;
      } else if (url.pathname === '/zh') {
        body = rednoteZhFeedHtml;
      } else if (url.pathname === '/explore' || url.pathname === '/') {
        body = rednoteFeedHtml;
      }
      await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body });
      return;
    }
    if (url.hostname === 'www.douyin.com' || url.hostname === 'douyin.com') {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: url.pathname.startsWith('/jingxuan') ? douyinPlayerHtml : douyinHtml,
      });
      return;
    }
    if (
      url.hostname === 'weibo.com' ||
      url.hostname === 'www.weibo.com' ||
      url.hostname.endsWith('.weibo.com')
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: weiboHtml,
      });
      return;
    }
    if (url.hostname === 'example.com' || url.hostname === 'www.example.com') {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><html><body><p id="plain">unsupported</p></body></html>',
      });
      return;
    }
    await route.abort();
  });

  mkdirSync(SCREENSHOTS, { recursive: true });
});

test.afterAll(async () => {
  for (const page of context?.pages() ?? []) {
    await page.close().catch(() => {});
  }
  await context
    ?.browser()
    ?.close()
    .catch(() => {});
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

async function writeStorage(items: Record<string, unknown>): Promise<void> {
  await worker.evaluate(async (payload) => {
    const api = (globalThis as unknown as { chrome: ChromeLike }).chrome;
    await api.storage.local.set(payload);
  }, items);
}

async function readSettings(): Promise<StoredSettings | undefined> {
  return (await worker.evaluate(async (key) => {
    const api = (globalThis as unknown as { chrome: ChromeLike }).chrome;
    const stored = await api.storage.local.get(key);
    return stored[key] as StoredSettings | undefined;
  }, STORAGE_KEY)) as StoredSettings | undefined;
}

async function readSite(siteId: string): Promise<StoredSite | undefined> {
  return (await readSettings())?.sites?.[siteId];
}

async function setSiteEnabled(siteId: string, enabled: boolean): Promise<void> {
  const settings = (await readSettings()) ?? { schemaVersion: 2, sites: {} };
  settings.schemaVersion = 2;
  settings.sites[siteId] = {
    enabled,
    features: { ...DEFAULT_FEATURES, ...settings.sites[siteId]?.features },
  };
  await writeStorage({ [STORAGE_KEY]: settings });
}

async function sendRuntimeMessage(message: unknown): Promise<unknown> {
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

async function readDiagnosticsFor(urlPrefix: string): Promise<DiagnosticsShape | null> {
  return (await worker.evaluate(
    async ({ prefix, type }) => {
      const api = (globalThis as unknown as { chrome: ChromeLike }).chrome;
      const tabs = await api.tabs.query({});
      const tab = tabs.find((candidate) => (candidate.url ?? '').startsWith(prefix));
      if (typeof tab?.id !== 'number') {
        return null;
      }
      try {
        return await api.tabs.sendMessage(tab.id, { type });
      } catch {
        return null;
      }
    },
    { prefix: urlPrefix, type: 'wumen:get-diagnostics' },
  )) as DiagnosticsShape | null;
}

function ownedStyles(page: Page) {
  return page.locator('style[data-wumen-owner]');
}

async function openPopup(options: {
  url: string;
  granted?: boolean;
  diagnostics?: Record<string, unknown> | null;
}): Promise<Page> {
  const page = await context.newPage();
  await page.setViewportSize({ width: 340, height: 640 });
  await page.addInitScript(
    (stub) => {
      const api = (
        globalThis as unknown as {
          chrome: {
            tabs: { query(): Promise<Array<{ id: number; url: string }>> };
            permissions: { contains(): Promise<boolean> };
            runtime: { sendMessage(message: unknown): Promise<unknown> };
          };
        }
      ).chrome;
      api.tabs.query = async () => [{ id: 1, url: stub.url }];
      api.permissions.contains = async () => stub.granted;
      api.runtime.sendMessage = async (message: unknown) => {
        const payload = message as { type?: string } | null;
        if (payload?.type === 'wumen:get-diagnostics-for-tab') {
          return stub.diagnostics ? { ok: true, diagnostics: stub.diagnostics } : { ok: false };
        }
        return { ok: true };
      };
    },
    {
      url: options.url,
      granted: options.granted ?? true,
      diagnostics: options.diagnostics ?? null,
    },
  );
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  return page;
}

test('fresh install: supported site auto-enhances without popup or welcome UI', async () => {
  const page = await context.newPage();
  await page.goto(`${ZHIHU_URL}?token=secret#answer`);

  await expect(page.locator('#login-modal')).toHaveAttribute(
    'data-wumen-hidden',
    ENGINE_HIDDEN_VALUE,
  );
  await expect(page.locator('.Modal-backdrop')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#app-download')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#ad-slot')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#advert-card')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#pc-word')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#goods-card')).toHaveAttribute('data-wumen-hidden');

  await expect(page.locator('#ordinary-sponsored')).not.toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#ad-sponsored')).toHaveAttribute('data-wumen-hidden');

  const article = page.locator('#answer-body');
  await expect(article).toBeVisible();
  await expect(article).toHaveAttribute('data-wumen-copy', ENGINE_COPY_VALUE);
  await expect(article).toContainText('登录弹窗不应遮挡这段内容');

  // The site already uses the canonical style id and its own hidden marker.
  await expect(page.locator('#wumen-style')).toHaveCount(1);
  expect(await page.locator('#wumen-style').textContent()).toContain('--site-style');
  await expect(ownedStyles(page)).toHaveCount(1);
  await expect(ownedStyles(page)).toHaveAttribute('id', /^wumen-style-/);
  await expect(page.locator('#site-owned')).toHaveAttribute('data-wumen-hidden', '');
  await expect(page.locator('#site-prehidden')).toHaveAttribute('data-wumen-hidden', 'site');
  await expect(page.locator('#plain-modal')).not.toHaveAttribute('data-wumen-hidden');

  // No welcome page, onboarding toast, overlay or injected iframe.
  await expect(
    page.locator('#wumen-welcome, #wumen-onboarding, #wumen-toast, .wumen-overlay, iframe'),
  ).toHaveCount(0);

  await expect
    .poll(async () => (await readDiagnosticsFor(ZHIHU_URL))?.diagnostics?.running, {
      timeout: 10_000,
    })
    .toBe(true);
  const diagnostics = await readDiagnosticsFor(ZHIHU_URL);
  expect(diagnostics?.diagnostics?.url).toBe(ZHIHU_URL);
  expect(diagnostics?.diagnostics?.url).not.toContain('token=secret');
  expect(diagnostics?.diagnostics?.status).toBe('running');
  expect(diagnostics?.diagnostics?.page.contentDetected).toBe(true);
  expect(diagnostics?.diagnostics?.errors).toEqual([]);

  const stored = await readSite('zhihu');
  expect(stored).toBeUndefined();

  await page.screenshot({ path: path.join(SCREENSHOTS, 'automated-zhihu.png'), fullPage: true });
  await page.close();
});

test('xiaohongshu enhances by default and hides only its login overlay', async () => {
  const page = await context.newPage();
  await page.goto(XIAOHONGSHU_URL);

  await expect(page.locator('.login-container')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('.reds-mask')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('.download-app')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#note-body')).toHaveAttribute('data-wumen-copy', ENGINE_COPY_VALUE);
  await expect(page.locator('#note-body')).toContainText('用于自动化验收的笔记正文');
  await page.close();
});

test('computed styles: engine CSS only affects instance-owned values and reverts fully', async () => {
  const page = await context.newPage();
  await page.goto(ZHIHU_URL);
  await expect(page.locator('#login-modal')).toHaveAttribute(
    'data-wumen-hidden',
    ENGINE_HIDDEN_VALUE,
  );

  const read = (): Promise<Record<string, string>> =>
    page.evaluate(() => {
      const pick = (selector: string): string | undefined => {
        const element = document.querySelector(selector);
        return element ? getComputedStyle(element).display : undefined;
      };
      return {
        engineHidden: pick('#login-modal') ?? '',
        siteOwned: pick('#site-owned') ?? '',
        sitePrehidden: pick('#site-prehidden') ?? '',
        copy: getComputedStyle(document.querySelector('#answer-body')!).webkitUserSelect,
        htmlOverflowY: getComputedStyle(document.documentElement).overflowY,
      };
    });

  const before = await read();
  expect(before.engineHidden).toBe('none');
  // Site-owned markers must never be affected by the engine stylesheet; the
  // pre-scoping global selector hid #site-owned even though the site never
  // asked for it (the bug this guards against).
  expect(before.siteOwned).not.toBe('none');
  // #site-prehidden is hidden by the site's own stylesheet, not by Wumen.
  expect(before.sitePrehidden).toBe('none');
  expect(before.copy).toBe('text');
  expect(before.htmlOverflowY).toBe('auto');

  await setSiteEnabled('zhihu', false);
  await expect
    .poll(
      async () =>
        page.evaluate(() => getComputedStyle(document.querySelector('#login-modal')!).display),
      { timeout: 5_000 },
    )
    .not.toBe('none');

  const paused = await read();
  expect(paused.engineHidden).not.toBe('none');
  expect(paused.siteOwned).not.toBe('none');
  // The site's own hiding survives the pause untouched.
  expect(paused.sitePrehidden).toBe('none');
  expect(paused.copy).toBe('auto');
  expect(paused.htmlOverflowY).toBe('visible');

  await page.close();
});

test('login intent: a search box focus never releases the login wall', async () => {
  const page = await context.newPage();
  await page.goto(ZHIHU_URL);
  await expect(page.locator('#login-modal')).toHaveAttribute(
    'data-wumen-hidden',
    ENGINE_HIDDEN_VALUE,
  );

  await page.locator('#header-search').focus();
  // A later mutation forces a re-apply; the late banner must still be hidden,
  // which fails whenever any input focus arms the page-level login window.
  await page.evaluate(() => {
    const banner = document.createElement('div');
    banner.className = 'LoginGuide';
    banner.id = 'late-banner';
    banner.textContent = '登录查看更多精彩内容';
    document.body.append(banner);
  });

  await expect(page.locator('#late-banner')).toHaveAttribute(
    'data-wumen-hidden',
    ENGINE_HIDDEN_VALUE,
    { timeout: 10_000 },
  );
  await expect(page.locator('#login-modal')).toHaveAttribute(
    'data-wumen-hidden',
    ENGINE_HIDDEN_VALUE,
  );
  await page.close();
});

test('login intent: clicking a login trigger yields to every login surface', async () => {
  const page = await context.newPage();
  await page.goto(ZHIHU_URL);
  await expect(page.locator('#login-modal')).toHaveAttribute(
    'data-wumen-hidden',
    ENGINE_HIDDEN_VALUE,
  );

  await page.locator('#header-login').click();
  // The click alone does not mutate the DOM; a probe node forces the
  // debounced re-apply that must now respect the page-level login window.
  await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.id = 'intent-probe';
    document.body.append(probe);
  });

  await expect(page.locator('#login-modal')).not.toHaveAttribute('data-wumen-hidden', {
    timeout: 10_000,
  });
  await expect(page.locator('#login-banner')).not.toHaveAttribute('data-wumen-hidden');

  // Typing into the now-visible form keeps it open for the rest of the window.
  await page.locator('#login-password').focus();
  await expect(page.locator('#login-password')).toBeFocused();
  await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.id = 'intent-probe-2';
    document.body.append(probe);
  });
  await expect(page.locator('#login-modal')).toBeVisible();
  await page.close();
});

test('login intent: a comment box never releases the login overlay', async () => {
  const page = await context.newPage();
  await page.goto(XIAOHONGSHU_URL);
  await expect(page.locator('.login-container')).toHaveAttribute('data-wumen-hidden');

  await page.locator('#comment-box').focus();
  await page.evaluate(() => {
    const download = document.createElement('div');
    download.className = 'download-app';
    download.id = 'late-download';
    download.textContent = '下载小红书 App';
    document.body.append(download);
  });

  await expect(page.locator('#late-download')).toHaveAttribute(
    'data-wumen-hidden',
    ENGINE_HIDDEN_VALUE,
    { timeout: 10_000 },
  );
  await expect(page.locator('.login-container')).toHaveAttribute('data-wumen-hidden');
  await page.close();
});

test('paused state survives a reload and never silently re-enables', async () => {
  await setSiteEnabled('zhihu', false);

  const page = await context.newPage();
  await page.goto(ZHIHU_URL);
  await page.waitForTimeout(500);

  await expect(page.locator('[data-wumen-hidden]')).toHaveCount(2);
  await expect(page.locator('#login-modal')).not.toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('.Modal-backdrop')).not.toHaveAttribute('data-wumen-hidden');
  await expect(ownedStyles(page)).toHaveCount(0);
  await expect(page.locator('#wumen-style')).toHaveCount(1);

  await page.reload();
  await page.waitForTimeout(500);
  await expect(page.locator('#login-modal')).not.toHaveAttribute('data-wumen-hidden');
  await expect(ownedStyles(page)).toHaveCount(0);
  expect((await readSite('zhihu'))?.enabled).toBe(false);

  await setSiteEnabled('zhihu', true);
  await expect(page.locator('#login-modal')).toHaveAttribute(
    'data-wumen-hidden',
    ENGINE_HIDDEN_VALUE,
  );
  await expect(ownedStyles(page)).toHaveCount(1);

  await page.close();
});

test('v1 settings migrate to v2 while preserving pause and custom features', async () => {
  await writeStorage({
    [LEGACY_STORAGE_KEY]: {
      schemaVersion: 1,
      sites: {
        zhihu: {
          enabled: false,
          features: { ...DEFAULT_FEATURES, ads: false },
        },
        weibo: {
          enabled: true,
          features: { ...DEFAULT_FEATURES, ads: false, recommend: true },
        },
      },
    },
  });

  const page = await context.newPage();
  await page.goto(ZHIHU_URL);
  await page.waitForTimeout(500);

  await expect(page.locator('#login-modal')).not.toHaveAttribute('data-wumen-hidden');
  await expect(ownedStyles(page)).toHaveCount(0);

  await expect.poll(async () => (await readSite('zhihu'))?.enabled, { timeout: 5_000 }).toBe(false);
  const settings = await readSettings();
  expect(settings?.schemaVersion).toBe(2);
  expect(settings?.sites.zhihu?.features.ads).toBe(false);
  expect(settings?.sites.weibo?.enabled).toBe(true);
  expect(settings?.sites.weibo?.features.ads).toBe(false);
  expect(settings?.sites.weibo?.features.recommend).toBe(true);

  await page.reload();
  await page.waitForTimeout(500);
  await expect(page.locator('#login-modal')).not.toHaveAttribute('data-wumen-hidden');
  expect((await readSite('zhihu'))?.enabled).toBe(false);

  await page.close();
});

test('site-owned attributes and later site changes are never overwritten', async () => {
  const page = await context.newPage();
  await page.goto(ZHIHU_URL);
  await expect(page.locator('#login-modal')).toHaveAttribute(
    'data-wumen-hidden',
    ENGINE_HIDDEN_VALUE,
  );

  await page.locator('#login-modal').evaluate((element) => {
    element.setAttribute('data-wumen-hidden', 'site-takeover');
  });
  await setSiteEnabled('zhihu', false);

  await expect(page.locator('#login-modal')).toHaveAttribute('data-wumen-hidden', 'site-takeover');
  await expect(page.locator('#site-owned')).toHaveAttribute('data-wumen-hidden', '');
  await expect(page.locator('#site-prehidden')).toHaveAttribute('data-wumen-hidden', 'site');
  await expect(page.locator('#wumen-style')).toHaveCount(1);
  await expect(ownedStyles(page)).toHaveCount(0);

  await page.close();
});

test('a hidden node that becomes normal content is restored', async () => {
  const page = await context.newPage();
  await page.goto(ZHIHU_URL);
  await expect(page.locator('#login-modal')).toHaveAttribute(
    'data-wumen-hidden',
    ENGINE_HIDDEN_VALUE,
  );
  await expect(page.locator('.Modal-backdrop')).toHaveAttribute('data-wumen-hidden');

  await page.locator('#login-modal, #site-prehidden').evaluateAll((elements) => {
    for (const element of elements) {
      element.setAttribute('class', 'normal-card');
    }
    const reused = elements[0];
    if (reused) {
      reused.textContent = '这现在是普通内容';
    }
  });

  await expect(page.locator('#login-modal')).not.toHaveAttribute('data-wumen-hidden', {
    timeout: 10_000,
  });
  await expect(page.locator('.Modal-backdrop')).not.toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#plain-modal')).not.toHaveAttribute('data-wumen-hidden');

  await page.close();
});

test('permission revocation disposes every zhihu tab and leaves xiaohongshu running', async () => {
  const first = await context.newPage();
  const second = await context.newPage();
  const other = await context.newPage();

  await first.goto(`${ZHIHU_URL}/a`);
  await second.goto(`${ZHIHU_URL}/b`);
  await other.goto(XIAOHONGSHU_URL);

  await expect(first.locator('#login-modal')).toHaveAttribute(
    'data-wumen-hidden',
    ENGINE_HIDDEN_VALUE,
  );
  await expect(second.locator('#login-modal')).toHaveAttribute(
    'data-wumen-hidden',
    ENGINE_HIDDEN_VALUE,
  );
  await expect(other.locator('.login-container')).toHaveAttribute('data-wumen-hidden');

  const response = await simulateExternalPermissionRemoval('zhihu');
  expect(response).toMatchObject({ ok: true, disabled: ['zhihu'] });

  await expect(first.locator('[data-wumen-hidden]')).toHaveCount(2, { timeout: 10_000 });
  await expect(second.locator('[data-wumen-hidden]')).toHaveCount(2, { timeout: 10_000 });
  await expect(ownedStyles(first)).toHaveCount(0);
  await expect(ownedStyles(second)).toHaveCount(0);
  await expect(first.locator('#wumen-style')).toHaveCount(1);
  await expect(second.locator('#wumen-style')).toHaveCount(1);

  await expect(other.locator('.login-container')).toHaveAttribute('data-wumen-hidden');
  await expect(ownedStyles(other)).toHaveCount(1);

  expect((await readSite('zhihu'))?.enabled).toBe(false);

  const reloaded = await context.newPage();
  await reloaded.goto(`${ZHIHU_URL}/c`);
  await reloaded.waitForTimeout(500);
  await expect(reloaded.locator('#login-modal')).not.toHaveAttribute('data-wumen-hidden');

  await setSiteEnabled('zhihu', true);
  await expect(reloaded.locator('#login-modal')).toHaveAttribute(
    'data-wumen-hidden',
    ENGINE_HIDDEN_VALUE,
  );

  await Promise.all([first.close(), second.close(), other.close(), reloaded.close()]);
});

test('zhihu survives 20 consecutive pause and resume cycles', async () => {
  const page = await context.newPage();
  await page.goto(ZHIHU_URL);
  await expect(page.locator('#login-modal')).toHaveAttribute(
    'data-wumen-hidden',
    ENGINE_HIDDEN_VALUE,
  );

  for (let cycle = 0; cycle < 20; cycle += 1) {
    await setSiteEnabled('zhihu', false);
    await page.waitForTimeout(70);
    await setSiteEnabled('zhihu', true);
    await page.waitForTimeout(70);
  }

  await expect(ownedStyles(page)).toHaveCount(1);
  await expect(page.locator('#login-modal')).toHaveAttribute(
    'data-wumen-hidden',
    ENGINE_HIDDEN_VALUE,
  );

  await setSiteEnabled('zhihu', false);
  await expect(ownedStyles(page)).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator('#login-modal')).not.toHaveAttribute('data-wumen-hidden');

  await setSiteEnabled('zhihu', true);
  await expect(page.locator('#login-modal')).toHaveAttribute(
    'data-wumen-hidden',
    ENGINE_HIDDEN_VALUE,
  );
  await expect(ownedStyles(page)).toHaveCount(1);

  const diagnostics = await readDiagnosticsFor(ZHIHU_URL);
  expect(diagnostics?.diagnostics?.running).toBe(true);
  expect(diagnostics?.diagnostics?.observerActive).toBe(true);
  expect(diagnostics?.diagnostics?.errors).toEqual([]);

  await page.close();
});

test('bilibili keeps the player, danmaku and body while hiding reviewed ad slots', async () => {
  const page = await context.newPage();
  await page.goto(BILIBILI_URL);

  await expect(page.locator('#dyn-ad')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#game-ad')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#tracked-ad')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#normal-card')).not.toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#bilibili-player')).not.toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#video')).not.toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#danmaku')).not.toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('body')).not.toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#article')).toHaveAttribute('data-wumen-copy', ENGINE_COPY_VALUE);

  await page.screenshot({ path: path.join(SCREENSHOTS, 'automated-bilibili.png'), fullPage: true });
  await page.close();
});

test('rednote note page: login, mask and app promo hidden, note copy restored', async () => {
  const page = await context.newPage();
  await page.goto(REDNOTE_URL);

  await expect(page.locator('#login')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#login-mask')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#open-app')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#note-body')).toHaveAttribute('data-wumen-copy', ENGINE_COPY_VALUE);
  await expect(page.locator('#note-desc')).toHaveAttribute('data-wumen-copy', ENGINE_COPY_VALUE);
  await expect(page.locator('#profile-desc')).not.toHaveAttribute('data-wumen-copy');
  await expect(page.locator('#site-copy-flag')).toHaveAttribute('data-wumen-copy', 'site-flag');
  await expect(page.locator('#note-body')).toContainText('RedNote 笔记正文');
  await expect(page.locator('[data-wumen-restricted]')).toHaveCount(0);

  await expect
    .poll(async () => (await readDiagnosticsFor(REDNOTE_URL))?.diagnostics?.gate?.content, {
      timeout: 10_000,
    })
    .toBe('ready');
  const diagnostics = await readDiagnosticsFor(REDNOTE_URL);
  expect(diagnostics?.diagnostics?.status).toBe('running');
  expect(diagnostics?.diagnostics?.gate?.restrictedViewShown).toBe(false);

  await page.screenshot({ path: path.join(SCREENSHOTS, 'automated-rednote.png'), fullPage: true });
  await page.close();
});

test('rednote captcha: restricted view explains the check with an independent shadow surface', async () => {
  const page = await context.newPage();
  await page.goto(REDNOTE_CAPTCHA_URL);

  const host = page.locator('[data-wumen-restricted]');
  await expect(host).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-wumen-restricted] p')).toHaveText(
    '该网站要求完成安全验证，当前内容暂不可访问。',
  );

  const surface = await page.evaluate(() => {
    const element = document.querySelector('[data-wumen-restricted]');
    const root = element?.shadowRoot;
    const style = element ? getComputedStyle(element) : null;
    return {
      position: style?.position ?? '',
      inset: [style?.top, style?.right, style?.bottom, style?.left].join(','),
      background: style?.backgroundColor ?? '',
      color: style?.color ?? '',
      paragraphs: root?.querySelectorAll('p').length ?? 0,
      interactive: root?.querySelectorAll('button, a, img, svg, input').length ?? 0,
      pagePreserved: Boolean(document.querySelector('#redcaptcha')),
    };
  });
  expect(surface.position).toBe('fixed');
  expect(surface.inset).toBe('0px,0px,0px,0px');
  expect(surface.background).toBe('rgb(250, 250, 250)');
  expect(surface.color).toBe('rgb(63, 63, 70)');
  expect(surface.paragraphs).toBe(1);
  expect(surface.interactive).toBe(0);
  expect(surface.pagePreserved).toBe(true);

  await expect
    .poll(async () => (await readDiagnosticsFor(REDNOTE_CAPTCHA_URL))?.diagnostics?.status, {
      timeout: 10_000,
    })
    .toBe('restricted');
  const diagnostics = await readDiagnosticsFor(REDNOTE_CAPTCHA_URL);
  expect(diagnostics?.diagnostics?.gate?.gateType).toBe('captcha');
  expect(diagnostics?.diagnostics?.gate?.content).toBe('empty');
  expect(diagnostics?.diagnostics?.gate?.policyAction).toBe('show-restricted');
  expect(diagnostics?.diagnostics?.gate?.restrictedViewShown).toBe(true);

  await page.screenshot({
    path: path.join(SCREENSHOTS, 'automated-rednote-restricted.png'),
    fullPage: true,
  });

  // Pause removes the overlay without touching the site DOM; resume restores it.
  await setSiteEnabled('rednote', false);
  await expect(host).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator('#redcaptcha')).toBeVisible();
  await expect(page.locator('body')).toContainText('请完成验证后继续访问');

  await setSiteEnabled('rednote', true);
  await expect(host).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#redcaptcha')).toBeVisible();

  await page.close();
});

test('rednote risk-control: restricted view explains the access limit', async () => {
  const page = await context.newPage();
  await page.goto(REDNOTE_RISK_URL);

  await expect(page.locator('[data-wumen-restricted]')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-wumen-restricted] p')).toHaveText(
    '该网站限制了当前访问，内容暂不可用。',
  );

  await expect
    .poll(async () => (await readDiagnosticsFor(REDNOTE_RISK_URL))?.diagnostics?.gate?.gateType, {
      timeout: 10_000,
    })
    .toBe('risk-control');
  await page.close();
});

test('rednote feed: app promo hidden while every note stays usable', async () => {
  const page = await context.newPage();
  await page.goto(REDNOTE_FEED_URL);

  await expect(page.locator('#open-app')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('.note-item')).toHaveCount(3);
  for (const item of await page.locator('.note-item').all()) {
    await expect(item).toBeVisible();
  }
  await expect(page.locator('[data-wumen-restricted]')).toHaveCount(0);

  await expect
    .poll(async () => (await readDiagnosticsFor(REDNOTE_FEED_URL))?.diagnostics?.gate?.content, {
      timeout: 10_000,
    })
    .toBe('ready');
  await page.close();
});

test('rednote zh feed: closeless login modal is hidden, scroll released, notes usable', async () => {
  const page = await context.newPage();
  await page.goto(REDNOTE_ZH_URL);

  await expect(page.locator('#login-modal')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#login-backdrop')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#login-mask')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#open-app')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('html')).not.toHaveClass(/reds-lock-scroll/);
  await expect(page.locator('.note-item')).toHaveCount(3);
  for (const item of await page.locator('.note-item').all()) {
    await expect(item).toBeVisible();
  }
  await expect(page.locator('[data-wumen-restricted]')).toHaveCount(0);

  await expect
    .poll(async () => (await readDiagnosticsFor(REDNOTE_ZH_URL))?.diagnostics?.gate?.content, {
      timeout: 10_000,
    })
    .toBe('ready');
  const diagnostics = await readDiagnosticsFor(REDNOTE_ZH_URL);
  expect(diagnostics?.diagnostics?.status).toBe('running');
  expect(diagnostics?.diagnostics?.gate?.restrictedViewShown).toBe(false);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).not.toBe(
    'hidden',
  );

  await page.screenshot({
    path: path.join(SCREENSHOTS, 'automated-rednote-zh.png'),
    fullPage: true,
  });
  await page.close();
});

test('rednote zh note detail: body, author, comments and native nav survive the login modal', async () => {
  const page = await context.newPage();
  await page.goto(REDNOTE_ZH_DETAIL_URL);

  await expect(page.locator('#login-modal')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#login-backdrop')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#note-body')).toBeVisible();
  await expect(page.locator('#note-body')).toHaveAttribute('data-wumen-copy', ENGINE_COPY_VALUE);
  await expect(page.locator('#note-body')).toContainText('本地化笔记详情的完整正文');
  await expect(page.locator('#author')).toBeVisible();
  await expect(page.locator('#comments .comment-item')).toHaveCount(2);
  await expect(page.locator('#note-media')).toBeVisible();
  await expect(page.locator('.main-nav')).toBeVisible();
  await expect(page.locator('html')).not.toHaveClass(/reds-lock-scroll/);
  await expect(page.locator('[data-wumen-restricted]')).toHaveCount(0);

  await expect
    .poll(
      async () => (await readDiagnosticsFor(REDNOTE_ZH_DETAIL_URL))?.diagnostics?.gate?.content,
      {
        timeout: 10_000,
      },
    )
    .toBe('ready');

  await page.screenshot({
    path: path.join(SCREENSHOTS, 'automated-rednote-zh-detail.png'),
    fullPage: true,
  });
  await page.close();
});

test('douyin jingxuan: clear screen on, danmaku off, logged-out input hidden, user choice kept', async () => {
  const page = await context.newPage();
  await page.goto(DOUYIN_PLAYER_URL);

  await expect(page.locator('#immersive')).toHaveAttribute('aria-checked', 'true', {
    timeout: 10_000,
  });
  await expect(page.locator('#danmaku')).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('#danmaku-input')).toHaveAttribute('data-wumen-player-hidden');
  await expect(page.locator('#video')).toBeVisible();
  for (const control of ['#volume', '#progress', '#subtitle', '#speed', '#fullscreen']) {
    await expect(page.locator(control)).toBeVisible();
  }
  await expect(page.locator('[data-wumen-restricted]')).toHaveCount(0);

  // A newly opened video gets the same defaults.
  await page.evaluate(() => {
    (window as unknown as { __loadNextVideo(id: string): void }).__loadNextVideo(
      '7710845137894609999',
    );
  });
  await expect(page.locator('#immersive')).toHaveAttribute('aria-checked', 'true', {
    timeout: 10_000,
  });
  await expect(page.locator('#danmaku')).toHaveAttribute('aria-checked', 'false');

  // A deliberate user change is not fought by the enhancement.
  await page.locator('#danmaku').click();
  await expect(page.locator('#danmaku')).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: '清屏' }).click();
  await expect(page.locator('#immersive')).toHaveAttribute('aria-checked', 'false');

  // Only trusted player choices survive a committed SPA route and control replacement.
  await page.evaluate(() => {
    (window as unknown as { __loadNextVideo(id: string): void }).__loadNextVideo(
      '7710845137894610000',
    );
  });
  await expect(page).toHaveURL(/modal_id=7710845137894610000$/);
  await page.waitForTimeout(900);
  await expect(page.locator('#danmaku')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#immersive')).toHaveAttribute('aria-checked', 'false');

  await page.screenshot({ path: path.join(SCREENSHOTS, 'automated-douyin-player.png') });
  await page.close();
});

test('bilibili home: live cards filtered, ads filtered independently, layout keeps normal cards', async () => {
  const page = await context.newPage();
  await page.goto(BILIBILI_FEED_URL);

  await expect(page.locator('#live-card')).toHaveAttribute('data-wumen-live-hidden', 'live');
  await expect(page.locator('#live_recommend_report')).toHaveAttribute(
    'data-wumen-live-hidden',
    'live',
  );
  for (const id of ['#normal-1', '#normal-2', '#normal-3']) {
    await expect(page.locator(id)).not.toHaveAttribute('data-wumen-live-hidden');
    await expect(page.locator(id)).toBeVisible();
  }
  await expect(page.locator('#ad-card')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('[data-wumen-restricted]')).toHaveCount(0);
  expect(
    await page.evaluate(() => getComputedStyle(document.querySelector('#live-card')!).display),
  ).toBe('none');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => document.documentElement.clientWidth),
  );

  await page.screenshot({
    path: path.join(SCREENSHOTS, 'automated-bilibili-feed.png'),
    fullPage: true,
  });
  await page.close();
});

test('bilibili home keeps native search and the header login that opens a panel', async () => {
  const page = await context.newPage();
  await page.goto(BILIBILI_FEED_URL);
  await expect(page.locator('#ad-card')).toHaveAttribute('data-wumen-hidden');
  const search = page.getByRole('searchbox');
  await expect(page.locator('.login-panel-popover')).not.toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('[data-wumen-scroll]')).toHaveCount(0);
  await page.evaluate(() => {
    document.body.style.minHeight = '240vh';
  });
  await page.mouse.move(420, 360);
  await page.mouse.wheel(0, 500);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await page.mouse.wheel(0, -500);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await search.fill('动画');
  await expect(search).toHaveValue('动画');
  const entry = page.locator('.header-avatar-unlogin-wrap span');
  await entry.evaluate((el) =>
    el.addEventListener('click', () => {
      const panel = document.createElement('div');
      panel.className = 'bili-mini-login';
      panel.textContent = '扫码登录';
      document.body.append(panel);
    }),
  );
  await entry.click();
  await expect(page.locator('.bili-mini-login')).toBeVisible();
  await expect(page.locator('#live-card')).toHaveAttribute('data-wumen-live-hidden', 'live');
  await expect(entry).toBeVisible();
  await page.close();
});

test('douyin keeps the player and description while hiding login, promo and sidebar ad', async () => {
  const page = await context.newPage();
  await page.goto(DOUYIN_URL);

  await expect(page.locator('#login-panel')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#app-download')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#feed-ad')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#sidebar-ad')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#sliderVideo')).not.toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#video')).not.toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#video-desc')).not.toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#video-desc')).toContainText('用于验收的视频描述内容');
  await expect(page.locator('[data-wumen-restricted]')).toHaveCount(0);
  await page.close();
});

test('weibo hides ads and login while keeping the posts readable', async () => {
  const page = await context.newPage();
  await page.goto(WEIBO_URL);

  await expect(page.locator('#pl_login_form')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#app-download')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#feed-ad')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#ug-ad')).toHaveAttribute('data-wumen-hidden');
  await expect(page.locator('#post-1')).toBeVisible();
  await expect(page.locator('#post-2')).toBeVisible();
  await expect(page.locator('#post-1')).toHaveAttribute('data-wumen-copy', ENGINE_COPY_VALUE);
  await expect(page.locator('[data-wumen-restricted]')).toHaveCount(0);
  await page.close();
});

test('real copy: a site copy blocker cannot intercept Wumen-restored text', async () => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: 'https://www.zhihu.com',
  });
  const page = await context.newPage();
  await page.goto(ZHIHU_URL);
  await expect(page.locator('#answer-body')).toHaveAttribute('data-wumen-copy', ENGINE_COPY_VALUE);

  const isolation = await page.evaluate(() => {
    const article = document.querySelector('#answer-body');
    if (!article) {
      return null;
    }
    const foreign = document.createElement('div');
    foreign.id = 'site-copy-flag';
    foreign.setAttribute('data-wumen-copy', 'site-flag');
    foreign.textContent = '站点自己的复制标记';
    document.body.append(foreign);
    const state = window as unknown as { __siteCopyHandled: boolean };
    state.__siteCopyHandled = false;
    const own = new ClipboardEvent('copy', { bubbles: true, cancelable: true });
    article.dispatchEvent(own);
    const ownHandled = state.__siteCopyHandled;
    state.__siteCopyHandled = false;
    const siteOwned = new ClipboardEvent('copy', { bubbles: true, cancelable: true });
    foreign.dispatchEvent(siteOwned);
    return {
      ownPrevented: own.defaultPrevented,
      ownHandled,
      siteOwnedHandled: state.__siteCopyHandled,
    };
  });
  expect(isolation).not.toBeNull();
  expect(isolation?.ownPrevented).toBe(false);
  expect(isolation?.ownHandled).toBe(false);
  expect(isolation?.siteOwnedHandled).toBe(true);

  await page.evaluate(() => {
    (window as unknown as { __siteCopyHandled: boolean }).__siteCopyHandled = false;
    const article = document.querySelector('#answer-body');
    const range = document.createRange();
    range.selectNodeContents(article!);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    (article as HTMLElement | null)?.focus();
  });
  await page.keyboard.press('Control+C');

  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('登录弹窗不应遮挡这段内容');
  expect(
    await page.evaluate(
      () => (window as unknown as { __siteCopyHandled: boolean }).__siteCopyHandled,
    ),
  ).toBe(false);

  await page.close();
});

test('a restricted page is reported as restricted instead of a false success', async () => {
  const page = await context.newPage();
  await page.goto('https://www.zhihu.com/signin');

  await expect
    .poll(
      async () => (await readDiagnosticsFor('https://www.zhihu.com/signin'))?.diagnostics?.status,
      {
        timeout: 10_000,
      },
    )
    .toBe('restricted');

  const diagnostics = await readDiagnosticsFor('https://www.zhihu.com/signin');
  expect(diagnostics?.diagnostics?.statusReason).toBeTruthy();
  expect(diagnostics?.diagnostics?.page.contentDetected).toBe(false);
  await expect(page.locator('.login-container')).not.toHaveAttribute('data-wumen-hidden');

  const popup = await openPopup({
    url: 'https://www.zhihu.com/signin',
    granted: true,
    diagnostics: {
      ...RUNNING_DIAGNOSTICS,
      url: 'https://www.zhihu.com/signin',
      status: 'restricted',
      statusReason: diagnostics?.diagnostics?.statusReason,
      page: { contentDetected: false, loginWallVisible: true, restrictionSignal: 'captcha' },
    },
  });
  await expect(popup.locator('.status')).toHaveText('已启用 · 网站仍要求登录或受限');
  await expect(popup.locator('.hint')).toContainText('不会绕过这些限制');
  await popup.screenshot({
    path: path.join(SCREENSHOTS, 'automated-popup-restricted.png'),
    fullPage: true,
  });
  await popup.close();

  await page.close();
});

test('unsupported sites are not injected', async () => {
  const page = await context.newPage();
  await page.goto('https://example.com/');
  await page.waitForTimeout(400);

  await expect(page.locator('[data-wumen-hidden]')).toHaveCount(0);
  await expect(page.locator('style[data-wumen-owner]')).toHaveCount(0);
  await expect(page.locator('#plain')).toBeVisible();
  await page.close();
});

test('popup: minimal UI without footer, real status, and a nine-section info center', async () => {
  const page = await openPopup({
    url: `${ZHIHU_URL}?token=secret`,
    granted: true,
    diagnostics: RUNNING_DIAGNOSTICS,
  });

  await expect(page.locator('.brand-name')).toHaveText('Wumen');
  await expect(page.locator('.site-name')).toHaveText('知乎');
  await expect(page.locator('.status')).toHaveText('已启用');
  await expect(page.locator('button.switch')).toHaveAttribute('aria-checked', 'true');
  const globalSwitch = page.getByRole('switch', { name: '全局启用' });
  await expect(globalSwitch).toHaveAttribute('aria-checked', 'true');
  await globalSwitch.focus();
  await page.keyboard.press('Space');
  await expect(page.locator('.status')).toHaveText('已暂停');
  await expect(page.locator('button.switch')).toBeDisabled();
  await expect(globalSwitch).toHaveAttribute('aria-checked', 'false');
  await globalSwitch.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.status')).toHaveText('已启用');
  await expect(page.locator('button.switch')).toBeEnabled();
  await expect(page.getByRole('link', { name: '问题反馈' })).toHaveAttribute(
    'href',
    /github\.com\/styayur\/wumen\/issues$/i,
  );
  await expect(page.locator('footer, .footer')).toHaveCount(0);
  await expect(page.getByText('本地运行 · 无浏览记录上传')).toHaveCount(0);
  await expect(page.locator('.info-button')).toBeVisible();

  const bodyBox = await page.locator('body').boundingBox();
  expect(bodyBox?.width).toBe(340);

  await page.screenshot({
    path: path.join(SCREENSHOTS, 'automated-popup-main.png'),
    clip: { x: 0, y: 0, width: 340, height: 180 },
  });

  await page.locator('.info-button').click();
  const info = page.locator('.info');
  await expect(info).toBeVisible();

  const summaries = page.locator('.info summary');
  await expect(summaries).toHaveCount(9);
  await expect(summaries).toHaveText([
    '当前网站',
    '功能开关',
    '权限',
    '规则与来源',
    '上游工程参考',
    '隐私',
    '诊断',
    '版本与许可证',
    '更新记录',
  ]);

  await expect(
    info
      .locator('.row-value')
      .filter({ hasText: /^0\.4\.0$/ })
      .first(),
  ).toBeVisible();

  await page.locator('.info details').evaluateAll((details) => {
    for (const detail of details) {
      (detail as HTMLDetailsElement).open = true;
    }
  });
  await expect(info.getByText('AGPL-3.0-only', { exact: true })).toBeVisible();
  await expect(info.getByText(releaseVersion, { exact: true })).toBeVisible();
  await expect(info).toContainText('v' + releaseVersion);
  await expect(info.getByText('支持等级', { exact: true })).toBeVisible();
  await expect(info).toContainText('v0.5.0-alpha.1');
  await expect(info).toContainText('v0.4.0-rc.2');
  await expect(info).toContainText('网站访问权限');
  await expect(page.getByRole('button', { name: '撤销当前网站权限' })).toHaveCount(0);

  const infoHeight = await page.locator('.info-body').evaluate((element) => element.scrollHeight);
  await page.setViewportSize({ width: 340, height: Math.min(infoHeight + 80, 4200) });
  await page.screenshot({
    path: path.join(SCREENSHOTS, 'automated-popup-info.png'),
    fullPage: true,
  });
  await page.setViewportSize({ width: 340, height: 640 });

  const adsToggle = page.locator('.info .toggle', { hasText: '广告及推广净化' }).locator('input');
  await expect(adsToggle).toBeChecked();
  await adsToggle.uncheck();
  await expect
    .poll(async () => (await readSite('zhihu'))?.features.ads, { timeout: 5_000 })
    .toBe(false);

  await page.locator('.back-button').click();
  await expect(info).toHaveCount(0);

  await page.locator('button.switch').click();
  await expect(page.locator('.status')).toHaveText('已暂停');
  await expect.poll(async () => (await readSite('zhihu'))?.enabled, { timeout: 5_000 }).toBe(false);

  await page.locator('button.switch').click();
  await expect(page.locator('.status')).toHaveText('已启用');
  await expect.poll(async () => (await readSite('zhihu'))?.enabled, { timeout: 5_000 }).toBe(true);

  await page.close();
});

test('popup distinguishes permission, pause, adapter and unsupported states', async () => {
  const missing = await openPopup({
    url: ZHIHU_URL,
    granted: false,
    diagnostics: RUNNING_DIAGNOSTICS,
  });
  await expect(missing.locator('.status')).toHaveText('缺少浏览器访问权限');
  await expect(missing.locator('button.switch')).toHaveAttribute('aria-checked', 'false');
  await missing.close();

  await setSiteEnabled('zhihu', false);
  const paused = await openPopup({
    url: ZHIHU_URL,
    granted: true,
    diagnostics: RUNNING_DIAGNOSTICS,
  });
  await expect(paused.locator('.status')).toHaveText('已暂停');
  await paused.close();

  await setSiteEnabled('zhihu', true);
  const notRunning = await openPopup({ url: ZHIHU_URL, granted: true, diagnostics: null });
  await expect(notRunning.locator('.status')).toHaveText('已启用 · 未在此页面运行');
  await expect(notRunning.locator('.hint')).toContainText('网站访问权限');
  await notRunning.close();

  await setSiteEnabled('zhihu', true);
  const adapterError = await openPopup({
    url: ZHIHU_URL,
    granted: true,
    diagnostics: { ...RUNNING_DIAGNOSTICS, status: 'error', statusReason: 'adapter-init-failed' },
  });
  await expect(adapterError.locator('.status')).toHaveText('已启用 · 适配器发生异常');
  await expect(adapterError.locator('.hint')).toContainText('页面保持原样');
  await adapterError.close();

  const unsupported = await openPopup({ url: 'https://example.com/', granted: true });
  await expect(unsupported.locator('.site-name')).toHaveText('当前网站暂不支持');
  await expect(unsupported.locator('button.switch')).toHaveCount(0);
  await unsupported.close();
});

test('Douyin xg-icon uses the active player, checks real state and reverses only owned changes', async () => {
  const page = await context.newPage();
  await page.goto(DOUYIN_PLAYER_URL);
  await page.evaluate(() => {
    document.body.innerHTML =
      '<div id="login-full-panel-test"><div style="width:200px;height:200px">登录</div></div><main></main>';
    const mount = (active: boolean) => {
      const root = document.createElement('div');
      root.dataset.e2e = active ? 'feed-active-video' : 'feed-video';
      root.innerHTML = `<div class="xgplayer"><video controls></video>
        <xg-icon class="xgplayer-immersive-switch-setting"><button aria-checked="true" class="xg-switch">清屏</button></xg-icon>
        <div class="danmakuContainer" data-e2e="danmaku-container"><div><div><span tabindex="0" data-popupid="tip" aria-describedby="tip"><span role="img" style="display:block;width:32px;height:32px"><svg width="22" height="22"><path fill="#FE2C55"></path><rect x="18"></rect></svg></span></span></div></div></div>
        <aside data-e2e="video-player-digg">点赞</aside></div>`;
      const player = root.querySelector('.xgplayer')!;
      const button = root.querySelector('button')!;
      button.onclick = () => {
        player.classList.toggle('immersive-player-switch-on');
        button.classList.toggle('xg-switch-checked');
      };
      root.querySelector('[role=img]')!.addEventListener('click', () => {
        const rect = root.querySelector('rect')!;
        const on = rect.getAttribute('x') === '18';
        rect.setAttribute('x', on ? '15.691' : '18');
        root.querySelector('path')!.setAttribute('fill', on ? '#A1A1A1' : '#FE2C55');
      });
      document.querySelector('main')!.append(root);
    };
    mount(false);
    mount(true);
  });
  const active = page.locator('[data-e2e=feed-active-video]');
  const inactive = page.locator('[data-e2e=feed-video]');
  const button = active.locator('button');
  const dot = active.locator('rect');
  await expect
    .poll(async () => (await readDiagnosticsFor(DOUYIN_PLAYER_URL))?.diagnostics?.status)
    .toBe('restricted');
  await expect(button).toHaveClass('xg-switch');
  await expect(dot).toHaveAttribute('x', '18');
  await page.locator('#login-full-panel-test').evaluate((el) => el.remove());
  await expect(button).toHaveClass(/xg-switch-checked/);
  await expect(dot).toHaveAttribute('x', '15.691');
  await expect(inactive.locator('button')).toHaveClass('xg-switch');
  await expect(inactive.locator('rect')).toHaveAttribute('x', '18');
  await expect(active.locator('aside')).toBeVisible();
  await expect(button).toHaveAttribute('aria-checked', 'true');
  await expect
    .poll(async () => (await readDiagnosticsFor(DOUYIN_PLAYER_URL))?.diagnostics?.player)
    .toMatchObject({ immersive: 'applied', danmaku: 'applied' });
  await setSiteEnabled('douyin', false);
  await expect(button).toHaveClass('xg-switch');
  await expect(dot).toHaveAttribute('x', '18');
  await setSiteEnabled('douyin', true);
  await expect(button).toHaveClass(/xg-switch-checked/);
  await expect(dot).toHaveAttribute('x', '15.691');
  await button.click();
  await active.locator('[role=img]').click();
  await expect
    .poll(async () => (await readDiagnosticsFor(DOUYIN_PLAYER_URL))?.diagnostics?.player)
    .toMatchObject({ immersive: 'user', danmaku: 'user' });
  await page.evaluate(() => history.pushState({}, '', '/jingxuan?modal_id=444'));
  await page.waitForTimeout(500);
  await expect(button).toHaveClass('xg-switch');
  await expect(dot).toHaveAttribute('x', '18');
  await page.close();
});

test('Popup separates adapter response from verified player changes', async () => {
  for (const [danmaku, hint] of [
    ['unconfirmed', '播放器偏好未完全确认'],
    ['applied', '播放器偏好已确认'],
  ] as const) {
    const popup = await openPopup({
      url: DOUYIN_PLAYER_URL,
      diagnostics: {
        ...RUNNING_DIAGNOSTICS,
        siteId: 'douyin',
        player: { enabled: true, immersive: 'matched', danmaku },
        corePerformance: { gateAllowed: true, pageState: 'ready' },
      },
    });
    await expect(popup.locator('.hint')).toHaveText(hint);
    await popup.locator('.info-button').click();
    await expect(popup.locator('.info')).toContainText('内容脚本响应');
    await expect(popup.locator('.info')).toContainText(danmaku === 'applied' ? '已应用' : '未确认');
    await popup.close();
  }
  const outside = await openPopup({ url: 'https://live.douyin.com/' });
  await expect(outside.locator('button.switch')).toHaveCount(0);
  await outside.close();
});
