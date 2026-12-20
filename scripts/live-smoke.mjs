import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const extensionArg = process.argv
  .find((argument) => argument.startsWith('--extension='))
  ?.slice('--extension='.length);
const extensionPath = extensionArg ? path.resolve(extensionArg) : '';
const outputPath = process.argv
  .find((argument) => argument.startsWith('--out='))
  ?.slice('--out='.length);
const screenshotDir = process.argv
  .find((argument) => argument.startsWith('--screenshots='))
  ?.slice('--screenshots='.length);

if (!extensionArg || !outputPath || !screenshotDir) {
  console.error('usage: node scripts/live-smoke.mjs --extension=DIR --out=FILE --screenshots=DIR');
  process.exit(1);
}

const TARGETS = [
  { id: 'zhihu', url: 'https://www.zhihu.com/' },
  { id: 'xiaohongshu', url: 'https://www.xiaohongshu.com/explore' },
  { id: 'douyin', url: 'https://www.douyin.com/' },
  { id: 'bilibili', url: 'https://www.bilibili.com/video/BV1xx411c7mD' },
  { id: 'weibo', url: 'https://weibo.com/' },
];

const RESTRICTION_PATTERNS = [
  /安全验证/,
  /验证码/,
  /请完成验证/,
  /异常访问/,
  /访问受限/,
  /403 Forbidden/i,
  /captcha/i,
];

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  locale: 'zh-CN',
  viewport: { width: 1280, height: 800 },
  ignoreDefaultArgs: ['--disable-extensions'],
  args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
});

const worker =
  context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 20_000 }));

mkdirSync(screenshotDir, { recursive: true });
mkdirSync(path.dirname(outputPath), { recursive: true });

const results = [];

async function readDomWithRetry(page) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await page.evaluate(() => ({
        hiddenMarkers: document.querySelectorAll('[data-wumen-hidden]').length,
        ownedStyle: document.querySelector('style[data-wumen-owner]') !== null,
        bodyText: (document.body?.innerText ?? '').slice(0, 2_000),
      }));
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      await page.waitForTimeout(1_500);
    }
  }
  throw new Error(lastError ?? 'page evaluate failed');
}

for (const target of TARGETS) {
  const page = await context.newPage();
  const record = {
    site: target.id,
    url: target.url,
    finalUrl: null,
    httpStatus: null,
    navigationError: null,
    injected: false,
    hiddenMarkers: 0,
    ownedStyle: false,
    restrictionSignal: null,
    diagnostics: null,
    screenshot: null,
    measuredAt: new Date().toISOString(),
  };

  try {
    const response = await page.goto(target.url, {
      waitUntil: 'domcontentloaded',
      timeout: 45_000,
    });
    record.httpStatus = response?.status() ?? null;
    await page.waitForTimeout(4_000);
    record.finalUrl = page.url();

    const dom = await readDomWithRetry(page);
    record.hiddenMarkers = dom.hiddenMarkers;
    record.ownedStyle = dom.ownedStyle;
    record.restrictionSignal =
      RESTRICTION_PATTERNS.map((pattern) => pattern.exec(dom.bodyText)?.[0] ?? null).find(
        (value) => value !== null,
      ) ?? null;
    record.injected = dom.ownedStyle || dom.hiddenMarkers > 0;

    try {
      const response = await worker.evaluate(async (hostname) => {
        const api = globalThis.chrome;
        const tabs = await api.tabs.query({});
        const tab = tabs.find((candidate) => {
          try {
            return new URL(candidate.url ?? '').hostname === hostname;
          } catch {
            return false;
          }
        });
        if (typeof tab?.id !== 'number') {
          return null;
        }
        return api.tabs.sendMessage(tab.id, { type: 'wumen:get-diagnostics' });
      }, new URL(page.url()).hostname);
      record.diagnostics = response?.diagnostics ?? null;
    } catch (error) {
      record.diagnostics = {
        unavailable: error instanceof Error ? error.message : String(error),
      };
    }
  } catch (error) {
    record.navigationError = error instanceof Error ? error.message : String(error);
  }

  const screenshot = path.join(screenshotDir, `live-${target.id}.png`);
  try {
    await page.screenshot({ path: screenshot, fullPage: false, timeout: 15_000 });
    record.screenshot = screenshot;
  } catch {
    record.screenshot = null;
  }

  results.push(record);
  await page.close();
}

writeFileSync(
  outputPath,
  `${JSON.stringify({ measuredAt: new Date().toISOString(), results }, null, 2)}\n`,
);
console.info(`wrote ${outputPath}`);
await context.close();
