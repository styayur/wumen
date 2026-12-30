// Anonymous fixed entry points. No page bodies, URLs, identifiers, queries,
// form values or network payloads are stored, even on error.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildEvidence } from './build-evidence.mjs';
import { protectedRoute, targets } from './public-targets.mjs';

const [directory, out, mode = 'douyin'] = process.argv.slice(2);
if (!directory || !out || !['douyin', 'entries'].includes(mode))
  throw Error('live-regions.mjs EXTENSION OUT [douyin|entries]');
const extension = path.resolve(directory);
const results = [];
const report = { ...buildEvidence(extension), mode, measuredAt: new Date().toISOString(), results };
const routes =
  mode === 'entries'
    ? Object.entries(targets).map(([site, [target]]) => [site, 'entry', 'https://' + target])
    : [
        '/',
        '/jingxuan',
        '/jingxuan?modal_id=7710845137894608147',
        '/video/7710845137894608147',
        '/recommend',
        '/search/自然',
        '/live',
      ].map((route, i) => [
        'douyin',
        ['home', 'curated', 'modal', 'video', 'recommend', 'search', 'live'][i],
        'https://www.douyin.com' + route,
      ]);
mkdirSync(path.dirname(out), { recursive: true });
const save = () => writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
const discovered = new Set();
for (const [site, entry, address] of routes) {
  const row = { site, entry, outcome: 'UNVERIFIED' };
  results.push(row);
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    locale: mode === 'entries' ? 'en-US' : 'zh-CN',
    viewport: { width: 1280, height: 850 },
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  try {
    report.browser = context.browser().version();
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent('serviceworker', { timeout: 10000 }));
    const page = await context.newPage();
    const origin = new URL(address).origin;
    const response = await page.goto(address, { waitUntil: 'domcontentloaded', timeout: 30000 });
    row.http = response?.status();
    await page.waitForTimeout(6000);
    const dest = new URL(page.url());
    if (!row.http || row.http >= 400 || dest.origin !== origin || protectedRoute(dest.pathname)) {
      row.outcome = 'BLOCKED';
      continue;
    }
    const info = await page.evaluate(() => {
      const shown = (el) =>
        el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible';
      const videos = Array.from(document.querySelectorAll('video')).filter(shown);
      const nav = performance.getEntriesByType('navigation')[0];
      return {
        challenge:
          /安全验证|访问异常|verify you are human|access denied|just a moment/i.test(
            document.title + document.body.innerText.slice(0, 180),
          ) ||
          [
            ...document.querySelectorAll(
              '#captcha_container,[data-sitekey],.captcha_verify_container',
            ),
          ].some(shown),
        domReadyMs: nav?.domContentLoadedEventEnd,
        visibleVideo: videos.length,
        playing: videos.filter((v) => !v.paused && !v.ended && v.readyState >= 2).length,
        workLinks: document.querySelectorAll(
          '[data-e2e="user-detail"] a[href*="/video/"],[data-e2e="user-post-list"] a[href]',
        ).length,
        comments: document.querySelectorAll('[data-e2e="comment-item"]').length,
      };
    });
    Object.assign(row, info);
    if (info.challenge) {
      row.outcome = 'BLOCKED';
      continue;
    }
    row.runtime = await worker
      .evaluate(async (origin) => {
        const tab = (await globalThis.chrome.tabs.query({})).find((t) =>
          t.url?.startsWith(origin + '/'),
        );
        if (!tab) return null;
        const d = (
          await globalThis.chrome.tabs.sendMessage(tab.id, { type: 'wumen:get-diagnostics' })
        )?.diagnostics;
        if (!d) return null;
        return {
          running: d.running,
          errors: d.errors.length,
          page: d.corePerformance?.pageType,
          gate: d.gate?.gateType,
          availability: d.availability,
          matched: d.ruleStats.reduce((n, r) => n + r.matched, 0),
          p95Ms: d.performance?.p95Ms,
          gateP95Ms: d.corePerformance?.gatePerformance?.p95Ms,
          listeners: d.resourceCounters?.eventListeners,
          observers: d.resourceCounters?.mutationObservers,
        };
      }, origin)
      .catch(() => null);
    if (row.runtime?.running && !row.runtime.errors) row.outcome = 'OBSERVED';
    if (mode === 'douyin') {
      for (const type of ['profile', 'note']) {
        if (discovered.has(type)) continue;
        const route = await page.evaluate((type) => {
          const pattern = type === 'note' ? /^\/note\/\d+$/ : /^\/user\/[\w-]+$/;
          return Array.from(document.links).find(
            (a) => a.origin === location.origin && pattern.test(a.pathname),
          )?.pathname;
        }, type);
        if (route) {
          discovered.add(type);
          routes.push([site, type, origin + route]);
        }
      }
    }
  } catch (error) {
    row.outcome =
      error.name === 'TimeoutError' || /net::/.test(error.message) ? 'BLOCKED' : 'UNVERIFIED';
    row.reason =
      error.name === 'TimeoutError' ? 'timeout' : /net::/.test(error.message) ? 'network' : 'probe';
  } finally {
    await context.close();
    save();
    console.info(site, entry, row.outcome);
  }
}
if (mode === 'douyin') {
  for (const entry of ['profile', 'note'])
    if (!discovered.has(entry)) results.push({ site: 'douyin', entry, outcome: 'NO_PUBLIC_LINK' });
  save();
}
