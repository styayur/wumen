// Anonymous, no credential submission. Select only reviewed public login labels.
// Each site is given a disposable profile. Reports contain no page URLs or text.
import { chromium } from '@playwright/test';
import { buildEvidence } from './build-evidence.mjs';
import { metaLocale } from './health-status.mjs';
import { targets } from './public-targets.mjs';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
const ext = path.resolve(process.env.EXTENSION || '.output/chrome-mv3');
const results = [];
for (const locale of ['en-US', 'zh-CN', 'zh-TW', 'ja-JP']) {
  for (const site of ['linkedin', 'threads', 'instagram']) {
    const ctx = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      locale,
      viewport: { width: 1280, height: 850 },
      args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
    });
    const row = { site, locale, browser: ctx.browser().version(), status: 'UNVERIFIED' };
    try {
      const page = await ctx.newPage();
      const [host, selector] = targets[site];
      const url = new URL('https://' + host);
      if (site !== 'linkedin') url.searchParams.set('hl', metaLocale(locale));
      const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(6500);
      if (!response?.ok() || new URL(page.url()).origin !== url.origin) {
        row.status = 'BLOCKED';
        continue;
      }
      row.loaded = true;
      if (!(await page.locator(':is(' + selector + '):visible').count())) continue;
      const entry =
        site === 'linkedin'
          ? page.locator('header a[href*="/login"]:visible').first()
          : page
              .getByText(
                /^(sign in|サインイン|log in with username instead|log in|登录|登入|改以用戶名稱登入|ログイン|代わりにユーザーネームでログイン|改用账号登录|.*用户名.*登录.*)$/i,
              )
              .filter({ visible: true })
              .first();
      const safe = await entry.evaluate(
        (e, origin) => {
          const el = e.closest('button,[role="button"],a[href],[role="link"]');
          if (!el || el.closest('[role="dialog"],form,article')) return false;
          if (!el.matches('a[href]')) return true;
          const next = new URL(el.href, location.href);
          return next.origin === origin && /^\/(?:accounts\/)?login(?:\/|$)/.test(next.pathname);
        },
        url.origin,
        { timeout: 4000 },
      );
      if (!safe) continue;
      await entry.click({ timeout: 4000 });
      row.clicked = true;
      await page.waitForTimeout(3500);
      row.loginRoute =
        new URL(page.url()).origin === url.origin &&
        /^\/(accounts\/)?login(?:\/|$)/.test(new URL(page.url()).pathname);
      row.fields = await page
        .locator('input[type=password]:visible,input[autocomplete=username]:visible')
        .count();
      row.status = row.fields > 0 && row.loginRoute ? 'PASS' : 'UNVERIFIED';
    } catch (error) {
      row.status = !row.loaded && /net::|Timeout/.test(error.message) ? 'BLOCKED' : 'UNVERIFIED';
    } finally {
      await ctx.close();
      results.push(row);
      writeFileSync(
        process.argv[2] || '.cache/login-probe.json',
        JSON.stringify({ ...buildEvidence(ext), results }, null, 2) + '\n',
      );
    }
  }
}
