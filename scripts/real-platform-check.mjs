import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const EXTENSION_PATH = path.resolve('.output/chrome-mv3');
const SCREENSHOTS = path.resolve('docs/testing/screenshots');
const RESULT_FILE = path.resolve('docs/testing/real-platform-results.json');

const SITES = [
  {
    id: 'zhihu',
    url: 'https://www.zhihu.com/',
    loginSelectors: ['.signFlowModal', '.Modal-backdrop', '.LoginGuide'],
  },
  {
    id: 'xiaohongshu',
    url: 'https://www.xiaohongshu.com/explore',
    loginSelectors: ['.login-container', '.login-modal', '.reds-mask', '.login-mask'],
  },
  {
    id: 'douyin',
    url: 'https://www.douyin.com/',
    loginSelectors: ['.login-mask', '.login-panel', '[class*="login-container"]', '[id*="login"]'],
  },
  {
    id: 'bilibili',
    url: 'https://www.bilibili.com/',
    loginSelectors: ['.bili-mini-mask', '.bili-mini-login', '.login-panel'],
  },
  {
    id: 'weibo',
    url: 'https://weibo.com/',
    loginSelectors: ['.woo-modal', '.login-popup', '[class*="login"]'],
  },
];

mkdirSync(SCREENSHOTS, { recursive: true });

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  locale: 'zh-CN',
  viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
});

const results = [];

for (const site of SITES) {
  const page = await context.newPage();
  const result = {
    site: site.id,
    url: site.url,
    status: 'not_executed',
    finalUrl: '',
    title: '',
    wumenStyle: false,
    hiddenCount: 0,
    copyCount: 0,
    visibleLoginOverlays: 0,
    note: '',
  };

  try {
    const response = await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    result.httpStatus = response?.status() ?? null;
    await page.waitForTimeout(6_000);

    const signals = await page.evaluate((selectors) => {
      const isVisible = (element) => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return (
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          Number(style.opacity) > 0 &&
          rect.width > 0 &&
          rect.height > 0
        );
      };
      const text = (document.body?.innerText ?? '').slice(0, 4000);
      return {
        url: `${location.origin}${location.pathname}`,
        title: document.title,
        wumenStyle: Boolean(document.getElementById('wumen-style')),
        hiddenCount: document.querySelectorAll('[data-wumen-hidden]').length,
        copyCount: document.querySelectorAll('[data-wumen-copy]').length,
        visibleLoginOverlays: selectors.reduce(
          (total, selector) =>
            total + Array.from(document.querySelectorAll(selector)).filter(isVisible).length,
          0,
        ),
        text,
      };
    }, site.loginSelectors);

    result.finalUrl = signals.url;
    result.title = signals.title;
    result.wumenStyle = signals.wumenStyle;
    result.hiddenCount = signals.hiddenCount;
    result.copyCount = signals.copyCount;
    result.visibleLoginOverlays = signals.visibleLoginOverlays;

    const blockedPatterns =
      /验证码|安全验证|安全限制|访问异常|异常访问|请完成验证|captcha|Access Denied|403 Forbidden/i;
    const loginRedirect = /\/signin|\/login|website-login|newlogin|verify|captcha/i.test(
      signals.url,
    );
    if (blockedPatterns.test(`${signals.title} ${signals.text}`) || loginRedirect) {
      result.status = 'blocked';
      result.note = '页面被重定向到登录、验证码或安全限制页，无法进行免登录验收';
    } else if (!signals.wumenStyle) {
      result.status = 'failed';
      result.note = '页面已加载，但未检测到 Wumen 注入的样式，内容脚本可能未运行';
    } else {
      result.status = 'signals_only';
      result.note = '检测到 Wumen 注入，但这只是自动信号，不构成人工 passed';
    }
  } catch (error) {
    result.status = 'blocked';
    result.note = `访问失败：${error instanceof Error ? error.message : String(error)}`;
  }

  try {
    await page.screenshot({
      path: path.join(SCREENSHOTS, `real-${site.id}.png`),
      fullPage: false,
    });
  } catch {
    // Screenshot failures do not change the site result.
  }

  await page.close();
  results.push(result);
  console.log(`${site.id}: ${result.status} | ${result.finalUrl} | hidden=${result.hiddenCount}`);
}

await context.close();

const payload = {
  executedAt: new Date().toISOString(),
  build: 'WUMEN_E2E=1 (pre-granted host permissions; test build)',
  browser: 'Playwright Chromium, fresh persistent profile, not signed in',
  results,
};
writeFileSync(RESULT_FILE, `${JSON.stringify(payload, null, 2)}\n`);
console.log(`results written to ${RESULT_FILE}`);
