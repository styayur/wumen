#!/usr/bin/env node
/**
 * Real-browser upgrade verification for Wumen v0.3.0-rc.2.
 *
 * Runs three scenarios in Chromium with the actual release archives:
 *   1. fresh-install-rc2   — v0.3.0-rc.2 from a clean profile
 *   2. upgrade-v0.2.0-rc.1 — v0.2.0-rc.1 release → v0.3.0-rc.2 build
 *   3. upgrade-v0.3.0-rc.1 — v0.3.0-rc.1 release → v0.3.0-rc.2 build
 *
 * The script verifies (among others):
 *   - settings migration (v1 → v2) preserving pause and custom features
 *   - legacy dynamic content-script cleanup (`wumen-` prefix, v0.2 path)
 *   - narrowed host permissions are covered by legacy wildcard grants
 *   - a paused site stays paused across the upgrade and a permission re-grant
 *   - a user-driven site-access revocation (chrome://extensions
 *     developerPrivate.updateSiteAccess) disables the site and flips the real
 *     popup into the missing-permission state
 *   - re-granting access never resumes explicitly disabled sites
 *   - a fresh install never creates settings for untouched sites
 *
 * The unpacked auto-grant covers manifest-declared host permissions, so the
 * native first-approval dialog itself stays a manual item (recorded in the
 * JSON output).
 *
 * Requires a production build first: `pnpm build` (not `build:e2e`).
 * Output: docs/testing/upgrade-v0.3.0-rc.2.json
 */

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = fileURLToPath(new URL('..', import.meta.url));
const PROD_BUILD = path.join(root, '.output', 'chrome-mv3');
const WORK_DIR = path.join(root, '.cache', 'upgrade-check');
const OUTPUT = path.join(root, 'docs', 'testing', 'upgrade-v0.3.0-rc.2.json');

const V020_ZIP = path.join(root, 'release', 'download-verify', 'wumen-0.2.0-rc.1-chrome-mv3.zip');
const V030RC1_ZIP = path.join(root, 'release', 'wumen-0.3.0-rc.1-chrome-mv3.zip');

const FIXTURES = path.join(root, 'tests', 'fixtures');
const STORAGE_KEY = 'wumen.settings.v2';
const LEGACY_STORAGE_KEY = 'wumen.settings.v1';

const ZHIHU_URL = 'https://www.zhihu.com/question/1';
const BILIBILI_URL = 'https://www.bilibili.com/video/BV1xx411c7mD';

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
];

// v0.2.0-rc.1 registered one dynamic content script per site after the user
// granted its wildcard; the format below is taken from the shipped v0.2.0
// bundle (id `wumen-<siteId>`, wildcard matches, persistAcrossSessions).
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
};

function fail(message) {
  console.error(`upgrade-check failed: ${message}`);
  process.exit(1);
}

function log(message) {
  console.info(`[upgrade-check] ${message}`);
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

/**
 * Evaluates in the page, retrying transient "context destroyed" errors that
 * happen when a navigation commits between polls.
 */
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
    const windowsZip = zip.replace(/\//g, '\\');
    const windowsDest = destination.replace(/\//g, '\\');
    execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Expand-Archive -LiteralPath '${windowsZip}' -DestinationPath '${windowsDest}' -Force`,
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

/**
 * Canonical JSON with recursively sorted object keys, so comparisons survive
 * Chrome's storage round-trip re-ordering object keys alphabetically.
 */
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

/**
 * Chromium caches extension service-worker script bytes under
 * `<profile>/Default/Service Worker` keyed by the script URL. An in-place
 * unpacked upgrade keeps the same URL, so the re-registered worker would keep
 * evaluating the old release's background code while the manifest on disk is
 * already new — a stale-code artifact real CRX updates do not have, because
 * Chrome's update pipeline re-registers the worker. Deleting the directory
 * before the relaunch emulates that update-time re-registration; extension
 * storage (`Local Extension Settings`) is untouched.
 */
function clearServiceWorkerCache(profileDir) {
  rmSync(path.join(profileDir, 'Default', 'Service Worker'), { recursive: true, force: true });
  rmSync(path.join(profileDir, 'Default', 'Extension Scripts'), { recursive: true, force: true });
}

function routeHandler() {
  const zhihuHtml = readFileSync(path.join(FIXTURES, 'zhihu.html'), 'utf8');
  const bilibiliHtml = readFileSync(path.join(FIXTURES, 'bilibili.html'), 'utf8');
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
        body: bilibiliHtml,
      });
      return;
    }
    await route.abort();
  };
}

async function launchWithExtension(userDataDir, extensionPath) {
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    locale: 'zh-CN',
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  });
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

async function permissionSnapshot(worker) {
  return worker.evaluate(async (narrowed) => {
    const all = await globalThis.chrome.permissions.getAll();
    const contains = {};
    for (const origin of narrowed) {
      contains[origin] = await globalThis.chrome.permissions.contains({ origins: [origin] });
    }
    return { origins: all.origins ?? [], contains };
  }, NARROWED_ORIGINS);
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

/** Waits until `selector` carries an engine-owned data-wumen marker. */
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

/** Waits until the storage settings satisfy `predicate` or the timeout hits. */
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

/**
 * Drives the real site-access control from the chrome://extensions WebUI:
 * `ON_CLICK` withholds host access (the extension sees permissions.onRemoved),
 * `ON_ALL_SITES` re-grants every manifest-declared host permission.
 */
async function setSiteAccess(siteAccessPage, extensionId, access) {
  return siteAccessPage.evaluate(
    async (payload) => {
      await window.chrome.developerPrivate.updateSiteAccess('https://www.bilibili.com/', [
        { id: payload.extensionId, siteAccess: payload.access },
      ]);
    },
    { extensionId, access },
  );
}

/**
 * Stage 1 of an upgrade scenario: run the old release, seed settings the way a
 * real user would have them, reproduce the legacy dynamic-script state, and
 * observe the pre-upgrade state.
 */
async function prepareOldVersion(scenario, zip, seedKey, seed, options) {
  const extensionDir = path.join(WORK_DIR, 'ext');
  const profileDir = path.join(WORK_DIR, 'profiles', scenario);
  rmSync(extensionDir, { recursive: true, force: true });
  rmSync(profileDir, { recursive: true, force: true });
  extractZip(zip, extensionDir);

  const oldVersion = readManifestVersion(extensionDir);
  const context = await launchWithExtension(profileDir, extensionDir);
  const worker = await getWorker(context);
  await storageSet(worker, seedKey, seed);
  await sleep(500);

  const storedSeed = await storageGet(worker, seedKey);
  expectTrue(
    canonicalJson(storedSeed) === canonicalJson(seed),
    scenario,
    'seed-written-before-upgrade',
    JSON.stringify(storedSeed),
  );

  const legacyScriptIds = [];
  if (options.registerLegacyScripts) {
    await worker.evaluate(
      async (specs) => {
        for (const spec of specs) {
          await globalThis.chrome.scripting.registerContentScripts([spec]);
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
    const registered = await registeredScriptIds(worker);
    for (const { siteId } of LEGACY_DYNAMIC_SCRIPTS) {
      expectTrue(
        registered.includes(`wumen-${siteId}`),
        scenario,
        `legacy-script-registered-${siteId}`,
        JSON.stringify(registered),
      );
      legacyScriptIds.push(`wumen-${siteId}`);
    }
  }

  if (options.visitBeforeUpgrade) {
    const page = await openPage(context, ZHIHU_URL);
    await page.waitForTimeout(800);
    const hidden = await countEngineHidden(page);
    // The seed pauses zhihu, so the old release must not enhance the page and
    // the two fixture-owned markers must survive untouched.
    expectTrue(
      hidden === 2,
      scenario,
      'old-version-leaves-paused-site-alone',
      `data-wumen-hidden count=${hidden} (expect 2 site-owned)`,
    );
    await page.close();
  }

  const preUpgrade = {
    version: oldVersion,
    scripts: await registeredScriptIds(worker),
    permissions: await permissionSnapshot(worker),
  };
  log(`old version ${oldVersion}: scripts=${JSON.stringify(preUpgrade.scripts)}`);
  await context.close();
  return { extensionDir, profileDir, oldVersion, preUpgrade, legacyScriptIds };
}

function verifyUpgradedSettings(scenario, settings) {
  const detail = settings?.diagnostics
    ? `schemaVersion=${settings?.schemaVersion} raw=${JSON.stringify(settings.diagnostics)}`
    : `schemaVersion=${settings?.schemaVersion}`;
  expectTrue(settings?.schemaVersion === 2, scenario, 'settings-migrated-to-v2', detail);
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
}

async function verifyUpgradedRuntime(scenario, context) {
  // Paused site stays paused: only the two site-owned markers exist.
  const pausedPage = await openPage(context, ZHIHU_URL);
  await pausedPage.waitForTimeout(800);
  const pausedHidden = await countEngineHidden(pausedPage);
  const pausedStyles = await countOwnedStyles(pausedPage);
  expectTrue(
    pausedHidden === 2,
    scenario,
    'paused-page-not-enhanced',
    `data-wumen-hidden count=${pausedHidden} (expect 2 site-owned)`,
  );
  expectTrue(pausedStyles === 0, scenario, 'paused-page-no-owned-styles');
  await pausedPage.close();

  // Enabled site enhances with the new build. The seed keeps the user's custom
  // feature flags (ads off, recommend on), so the observable enhancement on
  // this fixture is the copy-restore marker on the article body, not an
  // ad-hiding marker.
  const enabledPage = await openPage(context, BILIBILI_URL);
  expectTrue(
    await waitEnhanced(enabledPage, '#article', 'data-wumen-copy'),
    scenario,
    'enabled-page-enhanced',
  );
  const enabledStyles = await countOwnedStyles(enabledPage);
  expectTrue(
    enabledStyles === 1,
    scenario,
    'enabled-page-single-owned-stylesheet',
    `styles=${enabledStyles}`,
  );
  await enabledPage.close();

  // Legacy dynamic content scripts from pre-v0.3.0 releases are cleaned up.
  const worker = await getWorker(context);
  const scripts = await registeredScriptIds(worker);
  expectTrue(
    scripts.every((id) => !id.startsWith('wumen-')),
    scenario,
    'legacy-dynamic-scripts-removed',
    `registered ids=${JSON.stringify(scripts)}`,
  );
  return worker;
}

/** Scenario 1: fresh install of the rc.2 build on a clean profile. */
async function scenarioFreshInstall() {
  const scenario = 'fresh-install-rc2';
  log(scenario);
  const profileDir = path.join(WORK_DIR, 'profiles', scenario);
  rmSync(profileDir, { recursive: true, force: true });
  const context = await launchWithExtension(profileDir, PROD_BUILD);
  const worker = await getWorker(context);
  const extensionId = new URL(worker.url()).host;

  const before = await storageGet(worker, STORAGE_KEY);
  expectTrue(before === null, scenario, 'fresh-install-no-settings');
  const permissions = await permissionSnapshot(worker);
  expectTrue(
    NARROWED_ORIGINS.every((origin) => permissions.contains[origin] === true),
    scenario,
    'host-permissions-granted-on-install',
    JSON.stringify(permissions.contains),
  );

  const page = await openPage(context, ZHIHU_URL);
  // The login modal is intent-gated; automatic enhancement is verified through
  // markers that never require user input.
  expectTrue(
    await waitEnhanced(page, '#app-download'),
    scenario,
    'auto-enhance-without-onboarding',
  );
  expectTrue(await waitEnhanced(page, '#ad-slot'), scenario, 'auto-enhance-hides-ads');
  const styles = await countOwnedStyles(page);
  expectTrue(styles === 1, scenario, 'single-owned-stylesheet');
  await page.close();

  const after = await storageGet(worker, STORAGE_KEY);
  expectTrue(after === null, scenario, 'fresh-install-writes-no-settings');

  await context.close();
  return { extensionId };
}

/** Shared upgrade body for both old releases. */
async function scenarioUpgrade(scenario, zip, seedKey, seed, options) {
  log(scenario);
  const { extensionDir, profileDir, oldVersion, preUpgrade } = await prepareOldVersion(
    scenario,
    zip,
    seedKey,
    seed,
    options,
  );

  // In-place upgrade: same directory, same unpacked id, new contents.
  rmSync(extensionDir, { recursive: true, force: true });
  cpSync(PROD_BUILD, extensionDir, { recursive: true });
  clearServiceWorkerCache(profileDir);
  const newVersion = readManifestVersion(extensionDir);
  log(`upgraded on-disk extension to ${newVersion}; relaunching`);

  const context = await launchWithExtension(profileDir, extensionDir);
  const worker = await getWorker(context);
  const extensionId = new URL(worker.url()).host;

  const settings = await waitSettings(
    worker,
    (candidate) => candidate?.schemaVersion === 2 && candidate?.sites?.zhihu !== undefined,
  );
  verifyUpgradedSettings(scenario, settings);

  const permissions = await permissionSnapshot(worker);
  expectTrue(
    Object.values(permissions.contains).every(Boolean),
    scenario,
    'legacy-grant-covers-narrowed-origins',
    JSON.stringify(permissions.contains),
  );
  record(scenario, 'permission-origins-after-upgrade', true, JSON.stringify(permissions.origins));

  await verifyUpgradedRuntime(scenario, context);

  // Real user-driven revocation through the chrome://extensions site-access
  // control: the extension receives permissions.onRemoved and must disable the
  // affected sites instead of keeping them enabled without access.
  const siteAccessPage = await context.newPage();
  await siteAccessPage.goto(`chrome://extensions/?id=${extensionId}`);
  await siteAccessPage.waitForTimeout(800);
  await setSiteAccess(siteAccessPage, extensionId, 'ON_CLICK');
  const afterRemoval = await waitSettings(
    worker,
    (candidate) => candidate?.sites?.bilibili?.enabled === false,
    8_000,
  );
  expectTrue(
    afterRemoval?.sites?.bilibili?.enabled === false,
    scenario,
    'removal-disables-site',
    `bilibili.enabled=${afterRemoval?.sites?.bilibili?.enabled}`,
  );

  const removedPage = await openPage(context, BILIBILI_URL);
  await removedPage.waitForTimeout(800);
  expectTrue(!(await countOwnedStyles(removedPage)), scenario, 'removed-site-not-injected');
  await removedPage.close();

  // Real popup, real permission state. Only the active-tab lookup is redirected
  // to the fixture tab; permissions.contains runs against the real revoked
  // permission state.
  const popupPage = await context.newPage();
  await popupPage.addInitScript((url) => {
    const api = globalThis.chrome;
    if (api?.tabs) {
      api.tabs.query = async () => [{ id: 987_654, url }];
    }
  }, BILIBILI_URL);
  await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
  // The popup resolves its status after an async diagnostics round-trip; wait
  // for the loading state to settle before reading it.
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
  expectTrue(
    statusText.includes('缺少浏览器访问权限'),
    scenario,
    'popup-reports-missing-permission',
    `status="${statusText}"`,
  );
  await popupPage.close();

  // Re-grant through the same real control must not silently resume the
  // explicitly disabled sites.
  await setSiteAccess(siteAccessPage, extensionId, 'ON_ALL_SITES');
  await sleep(1_000);
  const resumedPermissions = await permissionSnapshot(worker);
  expectTrue(
    Object.values(resumedPermissions.contains).every(Boolean),
    scenario,
    'regrant-restores-host-access',
    JSON.stringify(resumedPermissions.contains),
  );
  const resumed = await storageGet(worker, STORAGE_KEY);
  expectTrue(
    resumed?.sites?.bilibili?.enabled === false,
    scenario,
    'regrant-does-not-resume-paused-site',
    `bilibili.enabled=${resumed?.sites?.bilibili?.enabled}`,
  );
  expectTrue(resumed?.sites?.zhihu?.enabled === false, scenario, 'regrant-does-not-resume-zhihu');
  const recheckPage = await openPage(context, BILIBILI_URL);
  await recheckPage.waitForTimeout(800);
  expectTrue(!(await countOwnedStyles(recheckPage)), scenario, 'regrant-still-not-enhancing');
  await recheckPage.close();
  await siteAccessPage.close();

  await context.close();
  return { oldVersion, newVersion, preUpgrade };
}

async function main() {
  if (!existsSync(path.join(PROD_BUILD, 'manifest.json'))) {
    fail(
      'missing .output/chrome-mv3/manifest.json — run `pnpm build` first (production, not build:e2e)',
    );
  }
  const background = readFileSync(path.join(PROD_BUILD, 'background.js'), 'utf8');
  if (background.includes('wumen:e2e-simulate-permission-removal')) {
    fail(
      '.output/chrome-mv3 contains the E2E test message — run `pnpm build` for the production build',
    );
  }
  if (!existsSync(V020_ZIP) || !existsSync(V030RC1_ZIP)) {
    fail('missing historical release zips under release/');
  }

  rmSync(WORK_DIR, { recursive: true, force: true });
  mkdirSync(WORK_DIR, { recursive: true });

  const seedFeatures = {
    zhihu: { enabled: false, features: { ...FEATURES, 'login-wall': false } },
    bilibili: { enabled: true, features: { ...FEATURES, ads: false, recommend: true } },
  };

  const fresh = await scenarioFreshInstall();
  const v020 = await scenarioUpgrade(
    'upgrade-v0.2.0-rc.1',
    V020_ZIP,
    LEGACY_STORAGE_KEY,
    { schemaVersion: 1, sites: seedFeatures },
    { visitBeforeUpgrade: true, registerLegacyScripts: true },
  );
  const v030 = await scenarioUpgrade(
    'upgrade-v0.3.0-rc.1',
    V030RC1_ZIP,
    STORAGE_KEY,
    { schemaVersion: 2, sites: seedFeatures },
    { visitBeforeUpgrade: false, registerLegacyScripts: false },
  );

  const failed = CHECKS.filter((check) => !check.passed);
  const result = {
    generatedAt: new Date().toISOString(),
    build: { path: '.output/chrome-mv3', manifestVersion: readManifestVersion(PROD_BUILD) },
    sources: {
      v020: path.relative(root, V020_ZIP),
      v030rc1: path.relative(root, V030RC1_ZIP),
    },
    scenarios: {
      'fresh-install-rc2': fresh,
      'upgrade-v0.2.0-rc.1': v020,
      'upgrade-v0.3.0-rc.1': v030,
    },
    summary: { total: CHECKS.length, passed: CHECKS.length - failed.length, failed: failed.length },
    checks: CHECKS,
    manualOnly: [
      '原生 permissions.request 授权弹窗无法自动化；真实首次授权交互需人工执行并记录。',
      '真实发行更新流程中新增必需 host 权限的浏览器审批页（扩展暂停等待用户批准）无法用 --load-extension 复现，需人工在正式安装链路上验证一次。',
      '真实公网平台（知乎/小红书/抖音/微博）的升级后行为按验收记录的人工清单执行。',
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
