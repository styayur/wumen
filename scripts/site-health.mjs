import { inspectPromotions, promotionGate } from './promotion-probe.mjs';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { assess, promptMatches, metaLocale, healthFiles } from './health-status.mjs';

import { publicLinks, targets } from './public-targets.mjs';
const extension = path.resolve(process.env.EXTENSION || '.output/chrome-mv3');
const out = path.resolve(process.env.HEALTH_OUT || '.cache/health');
const files = healthFiles(out, process.env.HEALTH_HISTORY || out);
const screenshots = process.env.LOCAL_SCREENSHOTS === '1' && !process.env.CI;
const locale = process.env.PROBE_LOCALE || 'en-US',
  colorScheme = process.env.PROBE_THEME || 'light';
const history = files.history(locale, colorScheme);
const hash = createHash('sha256')
  .update(readFileSync(path.join(extension, 'content-scripts/wumen.js')))
  .digest('hex');
const results = [];
const report = { measuredAt: new Date().toISOString(), locale, colorScheme, hash, results };
const save = () => {
  files.save(report);
  writeFileSync(
    path.join(out, 'matrix.md'),
    [
      '| Site | Status | Reason | Static P0 | Static evidence | Last healthy UTC |',
      '|---|---|---|---|---|---|',
      ...results.map(
        (r) =>
          '| ' +
          [r.site, r.status, r.reason, r.staticStatus, r.staticReason, r.lastHealthy ?? '—'].join(
            ' | ',
          ) +
          ' |',
      ),
    ].join('\n') + '\n',
  );
};

async function inspect(page, selector) {
  return page.evaluate((selector) => {
    const visible = (e) =>
      e.getClientRects().length > 0 &&
      getComputedStyle(e).visibility !== 'hidden' &&
      Number(getComputedStyle(e).opacity) > 0;
    const all = (s) => Array.from(document.querySelectorAll(s)).filter(visible);
    const items = all(selector);
    const hit = items.some((e) => {
      const r = e.getBoundingClientRect(),
        x = r.x + r.width / 2,
        y = r.y + Math.min(20, r.height / 2);
      const top = document.elementFromPoint(x, y);
      return top && (e.contains(top) || top.contains(e));
    });
    const blocked =
      /安全限制|安全验证|验证码中间页|访问异常|异常访问|access denied|blocked by network security|just a moment|security verification|attention required|verify you are human|ip at risk/i.test(
        document.title + ' ' + document.body.innerText.slice(0, 450),
      ) ||
      /\/(?:captcha|login|signin|website-login|challenge|checkpoint)(?:\/|$)/i.test(
        location.pathname,
      );
    const overlays = all(
      '[role="dialog"],[aria-modal="true"],.signFlowModal,.login-container,.bili-mini-login,.login-popup,.login-modal,#login-panel,desktop-dynamic-upsell-modal',
    );
    const promo = overlays.filter((e) =>
      /join threads|continue with instagram|sign up|log ?in|sign in|get the app|better on the app|登录|注册|登入|註冊|加入\s*Threads|使用\s*Instagram\s*帳號繼續|ログイン|登録/i.test(
        e.innerText,
      ),
    ).length;
    return {
      blocked,
      lang: document.documentElement.lang.slice(0, 12).replace(/[^A-Za-z-]/g, ''),
      content: items.length,
      interactive: hit,
      promo,
      focusedForm: overlays.some(
        (e) =>
          e.contains(document.activeElement) &&
          document.activeElement?.matches('input,textarea,[contenteditable]'),
      ),
      dialogs: overlays.length,
      marked: document.querySelectorAll('[data-wumen-hidden]').length,
      media: all('img,video').filter((m) => m.naturalWidth > 100 || m.readyState >= 2).length,
    };
  }, selector);
}

async function sample(site, [host, selector, link]) {
  const row = { site, host };
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    locale,
    colorScheme,
    viewport: { width: 1280, height: 850 },
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  try {
    report.browser = context.browser()?.version();
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent('serviceworker', { timeout: 12000 }));
    const toggle = (enabled) =>
      worker.evaluate(
        async ({ site, enabled }) =>
          globalThis.chrome.storage.local.set({
            'wumen.settings.v2': { schemaVersion: 2, sites: { [site]: { enabled } } },
          }),
        { site, enabled },
      );
    await toggle(false);
    const page = await context.newPage();
    const observe = async () => ({
      ...(await inspect(page, selector)),
      static: await page.evaluate(inspectPromotions, site),
    });
    const capture = async (phase) => {
      if (screenshots)
        await page
          .screenshot({ timeout: 5500, path: path.join(out, site + '-' + phase + '.png') })
          .catch(() => {});
    };
    const url = new URL('https://' + host);
    if (['threads', 'instagram'].includes(site)) url.searchParams.set('hl', metaLocale(locale));
    const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 30000 });
    row.http = response?.status();
    await page.waitForTimeout(5500);
    row.before = await observe();
    if (
      row.http === 200 &&
      !row.before.blocked &&
      !row.before.content &&
      new URL(page.url()).origin === url.origin
    ) {
      await page
        .locator(selector)
        .first()
        .waitFor({ state: 'visible', timeout: 6000 })
        .catch(() => {});
      row.before = await observe();
    }
    if (!row.http) row.incomplete = true;
    if (row.http >= 400 || new URL(page.url()).origin !== url.origin || row.before.blocked) {
      row.blocked = row.http >= 400 ? 'http-' + row.http : 'redirect-or-check';
      return row;
    }
    // A second session deliberately isolates the persistent, nonblocking card.
    // Use only the native Escape action. Never change a page node or answer a challenge.
    if (site === 'threads' && process.env.STATIC_ONLY === '1') {
      row.isolated = true;
      if (
        row.before.static.card &&
        row.before.promo &&
        !row.before.focusedForm &&
        row.before.content
      ) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(1300);
        row.before = await observe();
      }
      if (
        row.before.dialogs ||
        !row.before.static.card ||
        !row.before.interactive ||
        row.before.blocked
      ) {
        row.isolationMissing = true;
        return row;
      }
    }
    await capture('before');
    // Hold identities only in the test tab, never serialize public URLs in the artifact.
    const publicItems = await page.evaluateHandle(
      (sel) =>
        Array.from(document.querySelectorAll(sel))
          .filter((e) => e.getClientRects().length)
          .slice(0, 3)
          .map((e) => ({ node: e, href: e.getAttribute('href') })),
      selector,
    );
    await toggle(true);
    await page.waitForTimeout(2200);
    row.after = await observe();
    row.retained = await publicItems.evaluate(
      (items) =>
        items.length > 0 &&
        items.every(
          ({ node, href }) =>
            node.isConnected &&
            node.getClientRects().length > 0 &&
            node.getAttribute('href') === href,
        ),
    );
    await publicItems.dispose();
    await capture('after');
    row.runtime = await worker
      .evaluate(async (origin) => {
        const tab = (await globalThis.chrome.tabs.query({})).find((t) =>
          t.url?.startsWith(origin + '/'),
        );
        if (!tab) return null;
        const d = (
          await globalThis.chrome.tabs.sendMessage(tab.id, { type: 'wumen:get-diagnostics' })
        )?.diagnostics;
        return d
          ? {
              running: d.running,
              errors: d.errors.length,
              stats: d.ruleStats,
              runs: d.applyCount,
              callbacks: d.corePerformance?.observation?.callbacks,
            }
          : null;
      }, url.origin)
      .catch(() => null);
    if (row.runtime) {
      row.runtime.matches = promptMatches(row.runtime.stats);
      row.runtime.staticMatches = row.runtime.stats
        .filter((r) => r.ruleId.includes('-static-'))
        .reduce((sum, r) => sum + r.matched, 0);
      delete row.runtime.stats;
    }
    if (row.after.blocked || !row.after.content) return row;
    if (row.before.static.count || row.after.static.own) {
      await toggle(false);
      await page.waitForTimeout(1200);
      row.restored = await observe();
      await capture('restored');
      if (row.restored.blocked || !row.restored.content) {
        row.incomplete = true;
        return row;
      }
      await toggle(true);
      await page.waitForTimeout(1600);
      row.resumed = await observe();
      if (row.resumed.blocked || !row.resumed.content) {
        row.incomplete = true;
        return row;
      }
    }
    const position = () =>
      page.evaluate(() => {
        let el = document.elementFromPoint(innerWidth * 0.37, innerHeight * 0.5),
          y = 0;
        while (el) {
          y += el.scrollTop;
          el = el.parentElement;
        }
        return y;
      });
    const y = await position();
    await page.mouse.move(470, 410);
    await page.mouse.wheel(0, 530);
    await page.waitForTimeout(850);
    row.scrolled = (await position()) > y + 10;
    await page.mouse.wheel(0, -530);
    await page.waitForTimeout(650);
    const [publicLink, route] = publicLinks[site] || [
      link,
      /^\/(?:@?[\w.]+\/)?(?:post|p|reel|r\/[\w]+\/comments)\/[\w-]+/,
    ];
    if (publicLink && (link || row.before.static.count || row.before.promo)) {
      const a = page.locator(publicLink + ':visible').first();
      const href = await a.getAttribute('href', { timeout: 2000 }).catch(() => null);
      if (href) {
        const next = new URL(href, page.url());
        if (
          next.origin === url.origin &&
          route.test(next.pathname) &&
          next.pathname !== new URL(page.url()).pathname &&
          !next.username &&
          !next.password
        ) {
          await a.click({ timeout: 4500 }).catch(() => {});
          await page.waitForTimeout(4200);
          const dest = new URL(page.url());
          row.detail = await inspect(
            page,
            site === 'instagram'
              ? 'article img,article video,main video,[role="dialog"] video'
              : selector,
          );
          row.detail.static = await page.evaluate(inspectPromotions, site);
          row.navigated =
            dest.origin === next.origin &&
            dest.pathname === next.pathname &&
            (site !== 'youtube' || dest.searchParams.get('v') === next.searchParams.get('v')) &&
            !!row.detail.content &&
            !row.detail.blocked &&
            !row.detail.promo;
          if (
            row.detail.blocked ||
            (!row.navigated &&
              (await page
                .locator('[role=dialog]:visible')
                .filter({
                  hasText:
                    /see this post|登录后查看|查看(?:这篇|此)帖子|查看(?:這篇|這則|此)貼文|登入後查看|ログインしてこの投稿|この投稿を見る|投稿を見るには/i,
                })
                .count()))
          )
            row.blocked = 'detail-access-check';
          if (row.navigated) await capture('detail');
        }
      }
    }
    return row;
  } catch (error) {
    if (/net::|Timeout.*exceeded/.test(error.message) && !row.before)
      row.blocked = 'network-or-timeout';
    else row.incomplete = true;
    return row;
  } finally {
    await context.close();
  }
}
const queue = Object.entries(targets).filter(
  ([k]) => !process.argv[2] || process.argv[2].split(',').includes(k),
);
if (!queue.length) throw new Error('No known site selected');
async function run() {
  while (queue.length) {
    const [site, target] = queue.shift();
    const row = await sample(site, target).catch(() => ({
      site,
      host: target[0],
      incomplete: true,
    }));
    const [p0, reasonP0] = promotionGate(row);
    row.staticStatus = p0;
    row.staticReason = reasonP0;
    const [status, reason] = assess(row);
    if (status === 'BLOCKED') {
      row.staticStatus = status;
      row.staticReason = reason;
    }
    const last = history.find((r) => r.site === site)?.lastHealthy;
    const lastHealthy =
      status === 'HEALTHY'
        ? new Date().toISOString()
        : typeof last === 'string' && Number.isFinite(Date.parse(last))
          ? new Date(last).toISOString()
          : null;
    results.push({ ...row, status, reason, lastHealthy });
    if (['BROKEN', 'DEGRADED'].includes(status))
      console.warn(
        '::warning::' +
          site +
          ' ' +
          reason +
          ' — reproduce with PROBE_LOCALE=' +
          locale +
          ' PROBE_THEME=' +
          colorScheme +
          ' node scripts/site-health.mjs ' +
          site,
      );
    console.info(site, status, reason);
    save();
  }
}
await run();
if (results.some((row) => row.incomplete)) process.exitCode = 1;
