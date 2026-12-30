#!/usr/bin/env node
/**
 * Release-asset verification for Wumen (legacy default v0.4.0-rc.2).
 *
 * Runs against the archives downloaded from the published GitHub Release
 * (not the local build), proving the shipped bytes install and migrate:
 *   1. fresh-install-downloaded — downloaded rc.2 ZIP on a clean profile
 *   2. migrate-v1-downloaded    — v0.2.0-rc.1 release → downloaded rc.2 ZIP
 *
 * The script also re-hashes both downloaded archives with node:crypto and
 * compares them against the downloaded SHA256SUMS, independent of sha256sum.
 *
 * Requires the historical v0.2.0-rc.1 release zip under release/.
 * Output: docs/testing/release-verify-v0.4.0-rc.2.json
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildEvidence } from './build-evidence.mjs';
import { verifyAssets } from './release-provenance.mjs';
import { readiness } from './release-readiness.mjs';
import { chromium } from '@playwright/test';

const root = fileURLToPath(new URL('..', import.meta.url));
const versionArg = process.argv.find((arg) => arg.startsWith('--version='))?.slice(10);
const version = versionArg ?? '0.4.0-rc.2';
if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)) throw new Error('Invalid release version');
const development = /^0\.([678])\.0-dev\.([1-9]\d{0,3})$/.exec(version);
const modern = Number(version.split('.')[0]) > 0 || Number(version.split('.')[1]) >= 6;
const manifestTarget = development
  ? '0.' +
    (Number(development[1]) - 1) +
    '.0.' +
    ((development[1] === '6' ? 3 : 0) + Number(development[2]))
  : /^0\.5\.0-alpha\.\d+$/.test(version)
    ? version.replace('0.5.0-alpha.', '0.5.0.')
    : version === '0.9.0-alpha.1'
      ? '0.8.0.1'
      : version.split('-')[0];
const prepare = process.argv.includes('--prepare-evidence');
const candidate = process.argv.includes('--candidate') || prepare;
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (candidate && !versionArg) throw new Error('--candidate requires --version');
const releaseEvidence = path.join(root, '.cache', `release-${version}`);
const assetOrigin = prepare ? 'quarantine' : candidate ? 'local-candidate' : 'downloaded';
const freshScenario = `fresh-install-${assetOrigin}`;
const migrateScenario = `migrate-v1-${assetOrigin}`;
const RELEASE_DIR = versionArg
  ? path.join(releaseEvidence, assetOrigin)
  : path.join(root, '.output', 'release-verify-040rc2');
const RELEASE_ZIP = path.join(RELEASE_DIR, `wumen-${version}-chrome-mv3.zip`);
const SOURCE_ZIP = path.join(RELEASE_DIR, `wumen-${version}-source.zip`);
const multiplatform = modern && !['0.6.0-dev.1', '0.6.0-dev.2'].includes(version);
const bundles = ['chrome', 'msedge', 'firefox'].map((name) =>
  path.join(RELEASE_DIR, 'wumen-' + version + '-' + name + '-mv3.zip'),
);
const archives = multiplatform ? [...bundles, SOURCE_ZIP] : [RELEASE_ZIP, SOURCE_ZIP];
const SUMS_FILE = path.join(RELEASE_DIR, 'SHA256SUMS');
const V020_ZIP = path.join(root, 'release', 'download-verify', 'wumen-0.2.0-rc.1-chrome-mv3.zip');
const WORK_DIR = versionArg
  ? path.join(releaseEvidence, `work-${assetOrigin}`)
  : path.join(root, '.cache', 'release-verify');
const OUTPUT = versionArg
  ? path.join(releaseEvidence, `verification-${assetOrigin}.json`)
  : path.join(root, 'docs', 'testing', 'release-verify-v0.4.0-rc.2.json');

const FIXTURES = path.join(root, 'tests', 'fixtures');
const STORAGE_KEY = 'wumen.settings.v2';
const LEGACY_STORAGE_KEY = 'wumen.settings.v1';

const ZHIHU_URL = 'https://www.zhihu.com/question/1';
const BILIBILI_URL = 'https://www.bilibili.com/video/BV1xx411c7mD';
const BILIBILI_FEED_URL = 'https://www.bilibili.com/';
const DOUYIN_PLAYER_URL = 'https://www.douyin.com/jingxuan?modal_id=7710845137894608147';
const REDNOTE_URL = 'https://www.rednote.com/explore/abc123';
const REDNOTE_ZH_URL = 'https://www.rednote.com/zh';
const REDNOTE_ZH_DETAIL_URL = 'https://www.rednote.com/zh/discovery/item/6688aabbccdd';
const REDNOTE_CAPTCHA_URL = 'https://www.rednote.com/website-login/captcha?redirectPath=%2Fexplore';

const NARROWED_ORIGINS = [
  '*://www.zhihu.com/*',
  '*://zhuanlan.zhihu.com/*',
  '*://www.xiaohongshu.com/*',
  '*://www.douyin.com/*',
  '*://www.bilibili.com/*',
  '*://space.bilibili.com/*',
  '*://live.bilibili.com/*',
  '*://t.bilibili.com/*',
  '*://search.bilibili.com/*',
  '*://weibo.com/*',
  '*://s.weibo.com/*',
  'https://rednote.com/*',
  'https://www.rednote.com/*',
];

const LEGACY_NARROWED_ORIGINS = NARROWED_ORIGINS.filter((origin) => !origin.includes('rednote'));

const LEGACY_DYNAMIC_SCRIPTS = [
  { siteId: 'zhihu', pattern: '*://*.zhihu.com/*' },
  { siteId: 'bilibili', pattern: '*://*.bilibili.com/*' },
];

const FEATURES = {
  'login-wall': true,
  ads: true,
  'app-prompt': true,
  copy: true,
  video: true,
  recommend: false,
  live: true,
  player: true,
};

function fail(message) {
  console.error(`release-verify failed: ${message}`);
  process.exit(1);
}

function log(message) {
  console.info(`[release-verify] ${message}`);
}

const CHECKS = [];

function record(scenario, id, passed, detail) {
  CHECKS.push({ scenario, id, passed, detail });
  console.info(`  ${passed ? 'ok' : 'FAIL'} ${scenario}/${id}${detail ? ` — ${detail}` : ''}`);
}

function expectTrue(condition, scenario, id, detail) {
  record(scenario, id, Boolean(condition), detail);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pageEvaluateRetry(page, fn, arg) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await page.evaluate(fn, arg);
    } catch (error) {
      const message = String(error?.message ?? error);
      if (
        attempt < 10 &&
        /Execution context was destroyed|Target closed|Cannot find context/i.test(message)
      ) {
        await sleep(200);
        continue;
      }
      throw error;
    }
  }
}

function extractZip(zip, destination) {
  mkdirSync(destination, { recursive: true });
  if (process.platform === 'win32') {
    const windowsZip = zip.replace(/\//g, '\\').replaceAll("'", "''");
    const windowsDest = destination.replace(/\//g, '\\').replaceAll("'", "''");
    execFileSync(
      'pwsh',
      [
        '-NoProfile',
        '-Command',
        `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory('${windowsZip}', '${windowsDest}')`,
      ],
      { stdio: 'pipe' },
    );
  } else {
    execFileSync('unzip', ['-q', zip, '-d', destination], { stdio: 'pipe' });
  }
}

function readManifestVersion(extensionDir) {
  return JSON.parse(readFileSync(path.join(extensionDir, 'manifest.json'), 'utf8')).version;
}

function canonicalJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function clearServiceWorkerCache(profileDir) {
  rmSync(path.join(profileDir, 'Default', 'Service Worker'), { recursive: true, force: true });
  rmSync(path.join(profileDir, 'Default', 'Extension Scripts'), { recursive: true, force: true });
}

function routeHandler() {
  const zhihuHtml = readFileSync(path.join(FIXTURES, 'zhihu.html'), 'utf8');
  const bilibiliHtml = readFileSync(path.join(FIXTURES, 'bilibili.html'), 'utf8');
  const bilibiliFeedHtml = readFileSync(path.join(FIXTURES, 'bilibili-feed.html'), 'utf8');
  const douyinHtml = readFileSync(path.join(FIXTURES, 'douyin.html'), 'utf8');
  const douyinPlayerHtml = readFileSync(path.join(FIXTURES, 'douyin-player.html'), 'utf8');
  const rednoteHtml = readFileSync(path.join(FIXTURES, 'rednote.html'), 'utf8');
  const rednoteZhFeedHtml = readFileSync(path.join(FIXTURES, 'rednote-zh-feed.html'), 'utf8');
  const rednoteZhDetailHtml = readFileSync(path.join(FIXTURES, 'rednote-zh-detail.html'), 'utf8');
  const rednoteRestrictedHtml = readFileSync(
    path.join(FIXTURES, 'rednote-restricted.html'),
    'utf8',
  );
  return async (route) => {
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
    if (url.hostname === 'www.bilibili.com' || url.hostname.endsWith('.bilibili.com')) {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: url.pathname === '/' ? bilibiliFeedHtml : bilibiliHtml,
      });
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
    if (url.hostname === 'www.rednote.com' || url.hostname === 'rednote.com') {
      let body = rednoteHtml;
      if (url.pathname.startsWith('/website-login')) {
        body = rednoteRestrictedHtml;
      } else if (url.pathname.startsWith('/zh/discovery/item/')) {
        body = rednoteZhDetailHtml;
      } else if (url.pathname === '/zh' || url.pathname === '/zh/') {
        body = rednoteZhFeedHtml;
      }
      await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body });
      return;
    }
    await route.abort();
  };
}

async function launchWithExtension(userDataDir, extensionPath, { activeTabUrl } = {}) {
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    locale: 'zh-CN',
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  });
  if (activeTabUrl) {
    // The popup resolves diagnostics for the active tab; redirect the lookup to
    // a fixture tab so the popup renders a real per-site state.
    await context.addInitScript((url) => {
      const api = globalThis.chrome;
      if (api?.tabs) {
        api.tabs.query = async () => [{ id: 987_654, url }];
      }
    }, activeTabUrl);
  }
  await context.route('**/*', routeHandler());
  return context;
}

async function getWorker(context) {
  return (
    context.serviceWorkers()[0] ??
    (await context.waitForEvent('serviceworker', { timeout: 30_000 }))
  );
}

async function storageGet(worker, key) {
  return worker.evaluate(async (storageKey) => {
    const stored = await globalThis.chrome.storage.local.get(storageKey);
    return stored[storageKey] ?? null;
  }, key);
}

async function storageSet(worker, key, value) {
  await worker.evaluate(
    async ({ storageKey, value: payload }) => {
      await globalThis.chrome.storage.local.set({ [storageKey]: payload });
    },
    { storageKey: key, value },
  );
}

const EXPECTED_ORIGINS = modern
  ? [
      ...NARROWED_ORIGINS,
      'https://www.threads.com/*',
      'https://www.instagram.com/*',
      'https://www.reddit.com/*',
      'https://x.com/*',
      'https://www.facebook.com/*',
      'https://www.pinterest.com/*',
      'https://www.quora.com/*',
      'https://www.tiktok.com/*',
      'https://www.linkedin.com/*',
      'https://www.youtube.com/*',
      'https://medium.com/*',
    ]
  : NARROWED_ORIGINS;
async function permissionSnapshot(worker, originsList = EXPECTED_ORIGINS) {
  return worker.evaluate(async (narrowed) => {
    const all = await globalThis.chrome.permissions.getAll();
    const contains = {};
    for (const origin of narrowed) {
      contains[origin] = await globalThis.chrome.permissions.contains({ origins: [origin] });
    }
    return {
      origins: all.origins ?? [],
      permissions: all.permissions ?? [],
      contains,
    };
  }, originsList);
}

async function registeredScriptIds(worker) {
  return worker.evaluate(async () => {
    const scripts = await globalThis.chrome.scripting.getRegisteredContentScripts();
    return scripts.map((script) => script.id);
  });
}

async function openPage(context, url) {
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

async function countEngineHidden(page) {
  return pageEvaluateRetry(page, () => document.querySelectorAll('[data-wumen-hidden]').length);
}

async function countOwnedStyles(page) {
  return pageEvaluateRetry(page, () => document.querySelectorAll('style[data-wumen-owner]').length);
}

async function waitEnhanced(page, selector, attribute = 'data-wumen-hidden', timeout = 10_000) {
  const started = Date.now();
  for (;;) {
    const found = await pageEvaluateRetry(
      page,
      (payload) => Boolean(document.querySelector(payload.sel)?.hasAttribute(payload.attr)),
      { sel: selector, attr: attribute },
    );
    if (found || Date.now() - started > timeout) {
      return found;
    }
    await sleep(250);
  }
}

async function waitSettings(worker, predicate, timeout = 15_000) {
  const started = Date.now();
  for (;;) {
    const settings = await storageGet(worker, STORAGE_KEY);
    if (settings !== null && predicate(settings)) {
      return settings;
    }
    if (Date.now() - started > timeout) {
      return settings;
    }
    await sleep(300);
  }
}

/** Opens the real popup page and waits for its async status to settle. */
async function openPopup(context, extensionId) {
  const popupPage = await context.newPage();
  await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
  let statusText = '';
  const started = Date.now();
  for (;;) {
    statusText =
      (await popupPage
        .locator('.status')
        .textContent()
        .catch(() => '')) ?? '';
    if (!statusText.includes('正在读取') || Date.now() - started > 10_000) {
      break;
    }
    await sleep(250);
  }
  return { popupPage, statusText };
}

/** Verifies the SHA256SUMS file against the downloaded archives. */
function verifySums() {
  const lines = readFileSync(SUMS_FILE, 'utf8').trim().split('\n');
  const paths = new Map(archives.map((file) => [path.basename(file), file]));
  for (const line of lines) {
    const entry = /^([\da-f]{64})\s+\*?(\S+)$/i.exec(line.trim());
    const file = entry?.[2];
    const archive = file && paths.get(file);
    if (!archive) throw new Error('Unexpected or duplicate archive in SHA256SUMS');
    paths.delete(file);
    const actual = createHash('sha256').update(readFileSync(archive)).digest('hex');
    expectTrue(actual === entry[1].toLowerCase(), 'checksums', `sha256-${file}`, actual);
  }
  expectTrue(
    paths.size === 0,
    'checksums',
    'sha256sums-covers-all-archives',
    `${lines.length} entries`,
  );
}

/** Scenario 1: the downloaded rc.2 ZIP installs and enhances on a clean profile. */
async function scenarioFreshInstall() {
  const scenario = freshScenario;
  log(scenario);
  const extensionDir = path.join(WORK_DIR, 'ext-downloaded');
  const profileDir = path.join(WORK_DIR, 'profiles', scenario);
  rmSync(extensionDir, { recursive: true, force: true });
  rmSync(profileDir, { recursive: true, force: true });
  extractZip(RELEASE_ZIP, extensionDir);

  const manifestVersion = readManifestVersion(extensionDir);
  expectTrue(manifestVersion === manifestTarget, scenario, 'manifest-version', manifestVersion);

  const manifest = JSON.parse(readFileSync(path.join(extensionDir, 'manifest.json'), 'utf8'));
  expectTrue(
    manifest.host_permissions.length === EXPECTED_ORIGINS.length &&
      EXPECTED_ORIGINS.every((origin) => manifest.host_permissions.includes(origin)),
    scenario,
    'manifest-reviewed-origins',
    JSON.stringify(manifest.host_permissions),
  );
  const manifestText = JSON.stringify(manifest);
  expectTrue(
    !manifestText.includes('all_urls') && !(manifestText.match(/e2e/gi) ?? []).length,
    scenario,
    'manifest-no-allurls-no-e2e',
  );

  const context = await launchWithExtension(profileDir, extensionDir, { activeTabUrl: ZHIHU_URL });
  const worker = await getWorker(context);
  const extensionId = new URL(worker.url()).host;

  const before = await storageGet(worker, STORAGE_KEY);
  expectTrue(before === null, scenario, 'fresh-install-no-settings');

  const permissions = await permissionSnapshot(worker);
  expectTrue(
    Object.values(permissions.contains).every(Boolean) &&
      permissions.origins.length === EXPECTED_ORIGINS.length,
    scenario,
    'permissions-reviewed-origins',
    JSON.stringify(permissions.origins),
  );
  expectTrue(
    ['storage', 'scripting', 'activeTab'].every((perm) => permissions.permissions.includes(perm)),
    scenario,
    'permissions-three-apis',
    JSON.stringify(permissions.permissions),
  );

  const page = await openPage(context, ZHIHU_URL);
  expectTrue(
    await waitEnhanced(page, '#app-download'),
    scenario,
    'auto-enhance-without-onboarding',
  );
  expectTrue(await waitEnhanced(page, '#ad-slot'), scenario, 'auto-enhance-hides-ads');
  const styles = await countOwnedStyles(page);
  expectTrue(styles === 1, scenario, 'single-owned-stylesheet');
  await page.close();

  const rednote = await openPage(context, REDNOTE_URL);
  expectTrue(await waitEnhanced(rednote, '#login'), scenario, 'rednote-login-hidden');
  expectTrue(
    await waitEnhanced(rednote, '#note-body', 'data-wumen-copy'),
    scenario,
    'rednote-copy-restored',
  );
  expectTrue(
    await rednote.evaluate(
      () =>
        document.querySelector('#site-copy-flag')?.getAttribute('data-wumen-copy') === 'site-flag',
    ),
    scenario,
    'rednote-site-copy-untouched',
  );
  await rednote.close();

  const rednoteZh = await openPage(context, REDNOTE_ZH_URL);
  expectTrue(
    (await waitEnhanced(rednoteZh, '#open-app')) &&
      (await rednoteZh.locator('.phone-input').isVisible()),
    scenario,
    'rednote-zh-login-usable',
  );
  await rednoteZh.locator('.phone-input').focus();
  await rednoteZh.keyboard.press('1');
  await sleep(400);
  expectTrue(
    await rednoteZh.evaluate(
      () =>
        document.querySelectorAll('.note-item').length === 3 &&
        document.activeElement === document.querySelector('.phone-input') &&
        document.activeElement.value === '1' &&
        document.documentElement.classList.contains('reds-lock-scroll'),
    ),
    scenario,
    'rednote-zh-login-focus-and-scroll-lock-preserved',
  );
  expectTrue(
    (await rednoteZh.locator('[data-wumen-restricted]').count()) === 0,
    scenario,
    'rednote-zh-no-restricted-view',
  );
  await rednoteZh.close();

  const rednoteZhDetail = await openPage(context, REDNOTE_ZH_DETAIL_URL);
  expectTrue(
    await waitEnhanced(rednoteZhDetail, '#note-body', 'data-wumen-copy'),
    scenario,
    'rednote-zh-detail-copy-restored',
  );
  expectTrue(
    await rednoteZhDetail.evaluate(
      () =>
        Boolean(document.querySelector('#author')) &&
        document.querySelectorAll('#comments .comment-item').length === 2 &&
        !document.querySelector('[data-wumen-restricted]'),
    ),
    scenario,
    'rednote-zh-detail-content-kept',
  );
  await rednoteZhDetail.close();

  const douyin = await openPage(context, DOUYIN_PLAYER_URL);
  await douyin
    .waitForFunction(
      () => document.querySelector('#immersive')?.getAttribute('aria-checked') === 'true',
      { timeout: 10_000 },
    )
    .catch(() => {});
  const douyinState = await douyin.evaluate(() => ({
    immersive: document.querySelector('#immersive')?.getAttribute('aria-checked'),
    danmaku: document.querySelector('#danmaku')?.getAttribute('aria-checked'),
    inputHidden: document.querySelector('#danmaku-input')?.hasAttribute('data-wumen-player-hidden'),
  }));
  expectTrue(
    douyinState.immersive === 'true' &&
      douyinState.danmaku === 'false' &&
      douyinState.inputHidden === true,
    scenario,
    'douyin-player-defaults',
    JSON.stringify(douyinState),
  );
  await douyin.close();

  const bilibiliFeed = await openPage(context, BILIBILI_FEED_URL);
  await bilibiliFeed
    .waitForFunction(
      () => document.querySelector('#live-card')?.hasAttribute('data-wumen-live-hidden'),
      { timeout: 10_000 },
    )
    .catch(() => {});
  expectTrue(
    await bilibiliFeed.evaluate(
      () =>
        Boolean(document.querySelector('#live-card')?.hasAttribute('data-wumen-live-hidden')) &&
        Boolean(document.querySelector('#normal-1')) &&
        !document.querySelector('#normal-1')?.hasAttribute('data-wumen-live-hidden'),
    ),
    scenario,
    'bilibili-feed-live-filtered',
  );
  await bilibiliFeed.close();

  const captcha = await openPage(context, REDNOTE_CAPTCHA_URL);
  await captcha
    .waitForFunction(
      () =>
        Boolean(document.querySelector('[data-wumen-restricted]')?.shadowRoot?.querySelector('p')),
      { timeout: 10_000 },
    )
    .catch(() => {});
  const restricted = await captcha.evaluate(() => {
    const host = document.querySelector('[data-wumen-restricted]');
    const root = host?.shadowRoot;
    const style = host ? getComputedStyle(host) : null;
    return {
      text: root?.querySelector('p')?.textContent ?? '',
      position: style?.position ?? '',
      background: style?.backgroundColor ?? '',
      pagePreserved: Boolean(document.querySelector('#redcaptcha')),
    };
  });
  expectTrue(
    restricted.text === '该网站要求完成安全验证，当前内容暂不可访问。',
    scenario,
    'rednote-restricted-view',
    restricted.text.slice(0, 24),
  );
  expectTrue(
    restricted.position === 'fixed' &&
      restricted.background === 'rgb(250, 250, 250)' &&
      restricted.pagePreserved,
    scenario,
    'rednote-restricted-surface',
    JSON.stringify(restricted),
  );

  await storageSet(worker, STORAGE_KEY, {
    schemaVersion: 2,
    sites: { rednote: { enabled: false, features: { ...FEATURES } } },
  });
  await captcha
    .waitForFunction(() => !document.querySelector('[data-wumen-restricted]'), { timeout: 10_000 })
    .catch(() => {});
  expectTrue(
    (await captcha.evaluate(() => document.querySelectorAll('[data-wumen-restricted]').length)) ===
      0,
    scenario,
    'rednote-pause-hides-view',
  );
  await storageSet(worker, STORAGE_KEY, {
    schemaVersion: 2,
    sites: { rednote: { enabled: true, features: { ...FEATURES } } },
  });
  await captcha
    .waitForFunction(
      () =>
        Boolean(document.querySelector('[data-wumen-restricted]')?.shadowRoot?.querySelector('p')),
      { timeout: 10_000 },
    )
    .catch(() => {});
  expectTrue(
    (await captcha.evaluate(() => document.querySelectorAll('[data-wumen-restricted]').length)) ===
      1,
    scenario,
    'rednote-resume-shows-view',
  );
  await captcha.close();

  const { popupPage, statusText } = await openPopup(context, extensionId);
  expectTrue(statusText.length > 0, scenario, 'popup-renders-status', `status="${statusText}"`);
  expectTrue(
    (await popupPage.locator('button.switch').count()) === 1,
    scenario,
    'popup-has-site-switch',
  );
  await popupPage.locator('.info-button').click();
  await popupPage.locator('.info details').evaluateAll((details) => {
    for (const detail of details) {
      detail.open = true;
    }
  });
  const infoText = (await popupPage.locator('.info').textContent()) ?? '';
  expectTrue(infoText.includes(`v${version}`), scenario, 'popup-info-shows-release-notes');
  await popupPage.close();

  await context.close();
  return { extensionId, manifestVersion };
}

/** Scenario 2: v0.2.0-rc.1 upgrade to the downloaded rc.2 ZIP, v1 → v2 migration. */
async function scenarioMigrateFromV020() {
  const scenario = migrateScenario;
  log(scenario);
  const extensionDir = path.join(WORK_DIR, 'ext');
  const profileDir = path.join(WORK_DIR, 'profiles', scenario);
  rmSync(extensionDir, { recursive: true, force: true });
  rmSync(profileDir, { recursive: true, force: true });
  extractZip(V020_ZIP, extensionDir);
  const oldVersion = readManifestVersion(extensionDir);

  const seedFeatures = {
    zhihu: { enabled: false, features: { ...FEATURES, 'login-wall': false } },
    bilibili: { enabled: true, features: { ...FEATURES, ads: false, recommend: true } },
  };

  const oldContext = await launchWithExtension(profileDir, extensionDir);
  const oldWorker = await getWorker(oldContext);
  // CDP can report a worker before its storage and permission services
  // respond. Start the settling interval after a successful read barrier.
  // Never retry a failed seed assertion or overwrite a migrated preference.
  await oldWorker.evaluate(async () => {
    await globalThis.chrome.permissions.getAll();
    await globalThis.chrome.storage.local.get('wumen.settings.v1');
    await globalThis.chrome.scripting.getRegisteredContentScripts();
  });
  await sleep(1000);
  const v1Seed = { schemaVersion: 1, sites: seedFeatures };
  await storageSet(oldWorker, LEGACY_STORAGE_KEY, v1Seed);
  await sleep(500);
  const storedSeed = await storageGet(oldWorker, LEGACY_STORAGE_KEY);
  expectTrue(
    canonicalJson(storedSeed) === canonicalJson(v1Seed),
    scenario,
    'seed-written-before-upgrade',
  );
  await oldWorker.evaluate(
    async (specs) => {
      const registered = await globalThis.chrome.scripting.getRegisteredContentScripts();
      for (const spec of specs) {
        if (!registered.some(({ id }) => id === spec.id)) {
          await globalThis.chrome.scripting.registerContentScripts([spec]);
        }
      }
    },
    LEGACY_DYNAMIC_SCRIPTS.map(({ siteId, pattern }) => ({
      id: `wumen-${siteId}`,
      matches: [pattern],
      js: ['content-scripts/wumen.js'],
      runAt: 'document_start',
      persistAcrossSessions: true,
    })),
  );
  expectTrue(
    (await registeredScriptIds(oldWorker)).includes('wumen-zhihu'),
    scenario,
    'legacy-script-registered',
  );
  await oldContext.close();

  // In-place upgrade to the downloaded release ZIP.
  rmSync(extensionDir, { recursive: true, force: true });
  extractZip(RELEASE_ZIP, extensionDir);
  const newVersion = readManifestVersion(extensionDir);
  expectTrue(newVersion === manifestTarget, scenario, 'upgraded-to-target-version', newVersion);
  clearServiceWorkerCache(profileDir);

  const context = await launchWithExtension(profileDir, extensionDir, {
    activeTabUrl: BILIBILI_URL,
  });
  const worker = await getWorker(context);
  const extensionId = new URL(worker.url()).host;

  const settings = await waitSettings(
    worker,
    (candidate) => candidate?.schemaVersion === 2 && candidate?.sites?.zhihu !== undefined,
  );
  expectTrue(settings?.schemaVersion === 2, scenario, 'settings-migrated-to-v2');
  expectTrue(
    settings?.sites?.zhihu?.enabled === false,
    scenario,
    'paused-site-stays-paused',
    `zhihu.enabled=${settings?.sites?.zhihu?.enabled}`,
  );
  expectTrue(
    settings?.sites?.zhihu?.features?.['login-wall'] === false,
    scenario,
    'custom-feature-preserved-zhihu-login-wall',
  );
  expectTrue(settings?.sites?.bilibili?.enabled === true, scenario, 'enabled-site-stays-enabled');
  expectTrue(
    settings?.sites?.bilibili?.features?.ads === false,
    scenario,
    'custom-feature-preserved-bilibili-ads',
  );
  expectTrue(
    settings?.sites?.bilibili?.features?.recommend === true,
    scenario,
    'custom-feature-preserved-bilibili-recommend',
  );

  const permissions = await permissionSnapshot(worker, LEGACY_NARROWED_ORIGINS);
  expectTrue(
    Object.values(permissions.contains).every(Boolean),
    scenario,
    'upgraded-manifest-covers-legacy-origins',
    JSON.stringify(permissions.origins),
  );

  const scripts = await registeredScriptIds(worker);
  expectTrue(
    scripts.every((id) => !id.startsWith('wumen-')),
    scenario,
    'legacy-dynamic-scripts-removed',
    JSON.stringify(scripts),
  );

  const pausedPage = await openPage(context, ZHIHU_URL);
  await pausedPage.waitForTimeout(800);
  const pausedHidden = await countEngineHidden(pausedPage);
  expectTrue(
    pausedHidden === 2,
    scenario,
    'paused-page-not-enhanced',
    `data-wumen-hidden count=${pausedHidden} (expect 2 site-owned)`,
  );
  expectTrue(!(await countOwnedStyles(pausedPage)), scenario, 'paused-page-no-owned-styles');
  await pausedPage.close();

  const enabledPage = await openPage(context, BILIBILI_URL);
  expectTrue(
    await waitEnhanced(enabledPage, '#article', 'data-wumen-copy'),
    scenario,
    'enabled-page-enhanced',
  );
  await enabledPage.close();

  const { popupPage, statusText } = await openPopup(context, extensionId);
  expectTrue(statusText.length > 0, scenario, 'popup-renders-status', `status="${statusText}"`);
  await popupPage.close();

  await context.close();
  return { oldVersion, newVersion, extensionId };
}

async function main() {
  for (const file of [...archives, SUMS_FILE, V020_ZIP]) {
    if (!existsSync(file)) {
      fail(`missing ${path.relative(root, file)} — download the release assets first`);
    }
  }

  // Never install an archive after a failed checksum, even in a disposable profile.
  verifySums();
  if (CHECKS.some((c) => !c.passed)) throw new Error('Release checksum mismatch');
  const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
  if (digest(V020_ZIP) !== '83f20a3157c85da2907dad5d82aad7ddad927862b4ccb1b11eec2707bf9614f1')
    throw new Error('Unexpected v0.2.0-rc.1 migration input');
  const digests = Object.fromEntries(
    [...archives, SUMS_FILE].map((f) => [path.basename(f), digest(f)]),
  );
  const releaseId =
    versionArg && !candidate ? verifyAssets(version, digests, undefined, commit) : null;
  rmSync(WORK_DIR, { recursive: true, force: true });
  mkdirSync(WORK_DIR, { recursive: true });
  const builds = {};
  if (multiplatform) {
    for (const zip of bundles) {
      const browser = path.basename(zip).split('-').at(-2);
      const dir = path.join(WORK_DIR, browser);
      extractZip(zip, dir);
      execFileSync(
        process.execPath,
        [
          path.join(root, 'scripts/audit-manifest.mjs'),
          ...(browser === 'firefox' ? ['--firefox'] : []),
        ],
        { env: { ...process.env, WUMEN_AUDIT_DIR: dir } },
      );
      const item = buildEvidence(dir);
      expectTrue(
        item.version === manifestTarget &&
          (browser === 'firefox' || item.displayVersion === version),
        'archives',
        'version-' + browser,
        item.displayVersion,
      );
      builds[browser] = item;
    }
    expectTrue(
      builds.chrome.buildSha256 === builds.msedge.buildSha256,
      'archives',
      'edge-chrome-parity',
    );
  }
  if (CHECKS.some((c) => !c.passed)) throw new Error('Archive version or parity check failed');
  if (modern && !version.includes('-') && !prepare) {
    const gate = readiness(
      undefined,
      path.join(WORK_DIR, 'chrome'),
      path.join(WORK_DIR, 'firefox'),
    );
    if (
      gate.releaseGate !== 'PASS' ||
      Object.keys(digests).some((k) => gate.proof.assets[k] !== digests[k])
    )
      throw Error('Release evidence blocked or unapproved archive');
  }
  const fresh = await scenarioFreshInstall();
  const migrated = await scenarioMigrateFromV020();

  const failed = CHECKS.filter((check) => !check.passed);
  const result = {
    generatedAt: new Date().toISOString(),
    commit,
    ...(prepare ? { releaseGate: 'BLOCKED', purpose: 'verification-only' } : {}),
    release: `v${version}`,
    assetOrigin,
    releaseId,
    digests,
    builds,
    sources: {
      extensionZip: path.relative(root, RELEASE_ZIP),
      sourceZip: path.relative(root, SOURCE_ZIP),
      v020: path.relative(root, V020_ZIP),
    },
    scenarios: { [freshScenario]: fresh, [migrateScenario]: migrated },
    summary: { total: CHECKS.length, passed: CHECKS.length - failed.length, failed: failed.length },
    checks: CHECKS,
    manualOnly: [
      '原生 permissions.request 授权弹窗与真实 Chrome Web Store 安装链路无法自动化，需人工在浏览器中执行一次。',
      '下载产物的图形化解压与文件管理器操作未自动化。',
    ],
  };
  if (failed.length > 0) {
    result.failures = failed;
  }
  mkdirSync(path.dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, `${JSON.stringify(result, null, 2)}\n`);
  log(
    `wrote ${path.relative(root, OUTPUT)} — ${result.summary.passed}/${result.summary.total} checks passed`,
  );
  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((error) => {
  fail(error?.stack ?? String(error));
});
