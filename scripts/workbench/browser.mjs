import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { publicLinks, targets, protectedRoute } from '../public-targets.mjs';
import { chromeDir } from './evidence.mjs';

const flags = ['--disable-extensions-except=' + chromeDir, '--load-extension=' + chromeDir];
export const extra = {
  douyin: [
    'www.douyin.com/jingxuan',
    'www.douyin.com/video/7710845137894608147',
    'www.douyin.com/search/自然',
  ],
  bilibili: [
    'www.bilibili.com/video/BV1eY4YeCET9/',
    'search.bilibili.com/all?keyword=自然',
    't.bilibili.com/',
  ],
  zhihu: ['www.zhihu.com/search?type=content&q=自然', 'zhuanlan.zhihu.com/'],
};
export function pages(site) {
  if (!Object.hasOwn(targets, site)) throw Error('invalid');
  return [targets[site][0], ...(extra[site] || [])].map((h) => 'https://' + h);
}
// No debugging port, browser control, network inspection or access to the
// profile after launch. Both human flows use separate throwaway profiles.
export function openHuman(site, onClose) {
  const urls = pages(site);
  const folder = mkdtempSync(path.join(tmpdir(), 'wumen-review-'));
  const remove = () => {
    if (
      path.dirname(folder) !== path.resolve(tmpdir()) ||
      !path.basename(folder).startsWith('wumen-review-')
    )
      throw Error('invalid');
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    } catch {
      onClose('cleanup');
    }
  };
  return new Promise((resolve, reject) => {
    try {
      mkdirSync(path.join(folder, 'Default'));
      writeFileSync(
        path.join(folder, 'Default', 'Preferences'),
        JSON.stringify({
          credentials_enable_service: false,
          profile: { password_manager_enabled: false },
          autofill: { profile_enabled: false, credit_card_enabled: false },
        }),
      );
      const child = spawn(
        chromium.executablePath(),
        [
          '--user-data-dir=' + folder,
          ...flags,
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-sync',
          '--disable-background-mode',
          ...urls,
        ],
        { stdio: 'ignore', shell: false },
      );
      child.once('error', () => {
        remove();
        reject(Error('browser'));
      });
      child.once('spawn', () => resolve(child));
      child.once('exit', (code) => {
        onClose(code === 0 ? 'closed' : 'crash');
        remove();
      });
    } catch {
      remove();
      reject(Error('browser'));
    }
  });
}

// The public probe has a separate empty context. Only counters and booleans
// leave it. Never attach to the person's browser, even for anonymous review.
export async function observe(site) {
  const [host, selector] = targets[site];
  const out = {
    measuredAt: new Date().toISOString(),
    entry: null,
    scroll: null,
    detail: null,
    restore: null,
  };
  const context = await chromium.launchPersistentContext('', {
    headless: true,
    channel: 'chromium',
    args: flags,
    locale: 'zh-CN',
  });
  try {
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent('serviceworker', { timeout: 10000 }));
    const page = await context.newPage();
    const url = new URL('https://' + host);
    const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 25000 });
    const guarded = async () => {
      const to = new URL(page.url());
      if (to.origin !== url.origin || protectedRoute(to.pathname)) return true;
      return page
        .locator(
          'dialog[open],[role="dialog"],[aria-modal="true"],input[type="password"],iframe[src*="captcha" i],[data-sitekey],[data-wumen-restricted]',
        )
        .filter({ visible: true })
        .count()
        .then((n) => n > 0);
    };
    await page.waitForTimeout(3500);
    if (!response?.ok() || (await guarded())) return { ...out, stop: 'protected' };
    out.active = await worker.evaluate(async (origin) => {
      const [tab] = (await globalThis.chrome.tabs.query({})).filter((t) =>
        t.url?.startsWith(origin + '/'),
      );
      if (!tab) return false;
      const r = await globalThis.chrome.tabs.sendMessage(tab.id, { type: 'wumen:get-diagnostics' });
      return r?.diagnostics?.running === true;
    }, url.origin);
    out.entry = (await page.locator(selector).filter({ visible: true }).count()) > 0;
    if (!out.entry || !out.active) return out;
    const top = await page.evaluate(() => scrollY);
    await page.mouse.wheel(0, 540);
    await page.waitForTimeout(500);
    const pos = await page.evaluate(() => scrollY);
    out.scroll = pos > top + 30;
    if (!publicLinks[site] || (await guarded())) return out;
    const [css, pattern] = publicLinks[site];
    const next = await page.evaluate(
      ({ css, source }) => {
        const rx = new RegExp(source);
        for (const a of document.querySelectorAll(css)) {
          if (a.origin !== location.origin || !a.getClientRects().length || !rx.test(a.pathname))
            continue;
          if (a.pathname === location.pathname) continue;
          return a.origin + a.pathname;
        }
      },
      { css, source: pattern.source },
    );
    if (!next || protectedRoute(new URL(next).pathname)) return out;
    const res = await page.goto(next, { waitUntil: 'domcontentloaded', timeout: 18000 });
    await page.waitForTimeout(1400);
    const dest = new URL(page.url());
    if (!res?.ok() || (await guarded())) return { ...out, stop: 'protected' };
    out.detail = dest.origin === url.origin && pattern.test(dest.pathname);
    await page.goBack({ waitUntil: 'domcontentloaded', timeout: 18000 });
    await page.waitForTimeout(1400);
    out.restore =
      !(await guarded()) &&
      new URL(page.url()).pathname === url.pathname &&
      (await page.locator(selector).filter({ visible: true }).count()) > 0 &&
      Math.abs((await page.evaluate(() => scrollY)) - pos) < 60;
    return out;
  } catch {
    return { ...out, stop: 'network' };
  } finally {
    await context.close();
  }
}
