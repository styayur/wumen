// Public, anonymous Bilibili comparison. No account input, page text or screenshots.
import { chromium } from '@playwright/test';
import { buildEvidence } from './build-evidence.mjs';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
const site = 'https://www.bilibili.com/';
const builds = process.argv.slice(3);
if (!builds.length) throw Error('Usage: node scripts/bilibili-entry.mjs OUT BUILD [BUILD ...]');
const runs = [];
for (const folder of builds) {
  const ext = path.resolve(folder);
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    locale: 'zh-CN',
    viewport: { width: 1440, height: 900 },
    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
  });
  const data = {
    ...buildEvidence(ext),
    measuredAt: new Date().toISOString(),
    browser: ctx.browser().version(),
    locale: 'zh-CN',
    observations: [],
    status: 'UNVERIFIED',
  };
  try {
    const worker =
      ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
    const toggle = (enabled) =>
      worker.evaluate(
        async (enabled) =>
          globalThis.chrome.storage.local.set({
            'wumen.settings.v2': { schemaVersion: 2, sites: { bilibili: { enabled } } },
          }),
        enabled,
      );
    await toggle(false);
    const page = await ctx.newPage();
    const home = () =>
      new URL(page.url()).origin === 'https://www.bilibili.com' &&
      new URL(page.url()).pathname === '/';
    data.http = (
      await page.goto(site, { waitUntil: 'domcontentloaded', timeout: 30000 })
    )?.status();
    if (data.http !== 200 || !home()) {
      data.status = 'BLOCKED';
      continue;
    }
    await page.waitForTimeout(5500);
    for (const enabled of [false, true, false, true]) {
      if (!home()) {
        data.status = 'BLOCKED';
        break;
      }
      await toggle(enabled);
      await page.waitForTimeout(2200);
      if (
        !home() ||
        (await page
          .locator('[data-sitekey],iframe[src*="captcha" i],.geetest_panel,.bili-captcha')
          .count())
      ) {
        data.status = 'BLOCKED';
        break;
      }
      const entry = page
        .locator('.header-avatar-unlogin-wrap:visible')
        .getByText('登录', { exact: true })
        .filter({ visible: true });
      const row = {
        enabled,
        entry: await entry.count(),
        search: await page.locator('.nav-search-input:visible').count(),
        cards: await page.locator('.bili-video-card:visible').count(),
        app: await page.locator('a[href*="app.bilibili.com"]:visible').count(),
        marked: await page.locator('[data-wumen-hidden]').count(),
        hiddenHeader: await page
          .locator(
            '.header-avatar-unlogin-wrap[data-wumen-hidden],[data-wumen-hidden] .header-avatar-unlogin-wrap',
          )
          .count(),
      };
      data.observations.push(row);
      if (!row.cards) break;
    }
    const [native, on, restored, resumed] = data.observations;
    if (!resumed || !native.entry || native.marked || !native.search) continue;
    if ([on, resumed].some((row) => !row.entry && row.hiddenHeader)) {
      data.status = 'DEGRADED';
      data.failure = 'login-entry-lost';
      continue;
    }
    if (
      !restored.entry ||
      restored.marked ||
      !on.marked ||
      !resumed.marked ||
      data.observations.some(
        (row) => row.entry !== 1 || !row.search || !row.cards || row.hiddenHeader,
      )
    )
      continue;
    const entry = page
      .locator('.header-avatar-unlogin-wrap:visible')
      .getByText('登录', { exact: true })
      .filter({ visible: true });
    const auth = page.locator('input[type=password]:visible,input[type=tel]:visible');
    if (
      !home() ||
      (await auth.count()) ||
      !(await entry.evaluate((el) => !el.closest('a,form,[role=dialog]')))
    )
      continue;
    await entry.click({ timeout: 4000 });
    data.clicked = true;
    await page.waitForTimeout(2500);
    if (!home()) continue;
    data.fields = await auth.count();
    await page.waitForTimeout(16500);
    if (!home()) continue;
    data.fieldsAfterIntent = await auth.count();
    if (data.fields && data.fieldsAfterIntent) data.status = 'PASS';
  } catch (error) {
    data.failure = error.name;
  } finally {
    await ctx.close();
    runs.push(data);
    writeFileSync(process.argv[2], JSON.stringify(runs, null, 2) + '\n');
    console.info(data.displayVersion, data.status);
  }
}
