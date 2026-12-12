import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const option = (key) =>
  process.argv.find((arg) => arg.startsWith('--' + key + '='))?.slice(key.length + 3);
const only = option('only')?.split(',');
const folder = option('extension');
const output = option('out');
if (!folder || !output)
  throw new Error('usage: node scripts/live-matrix.mjs --extension=DIR --out=FILE');
const extension = path.resolve(folder);
const manifest = JSON.parse(readFileSync(path.join(extension, 'manifest.json'), 'utf8'));
const script = readFileSync(path.join(extension, 'content-scripts/wumen.js'));
const payload = {
  measuredAt: new Date().toISOString(),
  manifest: manifest.version_name ?? manifest.version,
  contentScriptSha256: createHash('sha256').update(script).digest('hex'),
  browser: '',
  samples: [],
};
const persist = () => {
  mkdirSync(path.dirname(output), { recursive: true });
  writeFileSync(output, JSON.stringify(payload, null, 2) + '\n');
};

// Fixed public entry points. Note and post details must come from a visible
// native link. Never fabricate a content identifier, token or an API response.
const targets = {
  zhihu: {
    origin: 'https://www.zhihu.com',
    paths: {
      home: '/',
      feed: '/hot',
      search: '/search?type=content&q=风景',
      detail: '/question/19550225',
    },
    selectors: {
      home: '.TopstoryItem',
      feed: '.HotItem, .HotList-item',
      search: '.SearchResult-Card, .SearchItem',
      detail: '.RichText, .AnswerItem',
    },
  },
  xiaohongshu: {
    origin: 'https://www.xiaohongshu.com',
    paths: { home: '/', feed: '/explore', search: '/search_result?keyword=风景' },
    selectors: {
      home: '.note-item',
      feed: '.note-item',
      search: '.search-result-container .note-item, .note-item',
      detail: '.note-content, .note-detail .desc, .note-slider img',
    },
    link: '.note-item a[href*="/explore/"],.note-item a[href*="/discovery/item/"]',
  },
  rednote: {
    origin: 'https://www.rednote.com',
    paths: { home: '/', feed: '/zh', search: '/zh/search_result?keyword=风景' },
    selectors: {
      home: '.note-item',
      feed: '.note-item',
      search: '.note-item',
      detail: '.note-content, .note-detail .desc, .note-slider img',
    },
    link: '.note-item a[href*="/explore/"],.note-item a[href*="/discovery/item/"]',
  },
  douyin: {
    origin: 'https://www.douyin.com',
    paths: {
      home: '/',
      feed: '/jingxuan',
      search: '/search/风景',
      detail: '/jingxuan?modal_id=7715442131309693178',
    },
    selectors: {
      home: '[data-e2e="feed-active-video"] video, .xgplayer video',
      feed: '.discover-video-card-item, [data-e2e="feed-active-video"] video, .xgplayer video',
      search: '[data-e2e="search-result"], [data-e2e="search-card-video"]',
      detail: '[data-e2e="feed-active-video"] video, .modalPlayer video',
    },
  },
  bilibili: {
    origin: 'https://www.bilibili.com',
    paths: {
      home: '/',
      feed: 'https://t.bilibili.com/',
      search: 'https://search.bilibili.com/all?keyword=风景',
      detail: '/video/BV1GJ411x7h7',
    },
    selectors: {
      home: '.bili-video-card, .feed-card',
      feed: '.bili-dyn-item',
      search: '.bili-video-card, .b-video-card, .video-item',
      detail: '#bilibili-player video, .bpx-player-container video',
    },
  },
  weibo: {
    origin: 'https://weibo.com',
    paths: { home: '/', feed: '/hot', search: 'https://s.weibo.com/weibo?q=风景' },
    selectors: {
      home: '.card-wrap, .WB_text, [action-type="feed_list_item"], article',
      feed: '.card-wrap, .WB_text, [action-type="feed_list_item"], article',
      search: '[action-type="feed_list_item"], .card-wrap .txt',
      detail: '.detail_wbtext,.WB_detail .WB_text,article',
    },
    link: 'article a[href*="/detail/"],article a[href*="weibo.com/"][title]',
  },
};

// Only booleans, counts and fixed labels leave the isolated browser. Do not
// include a tab URL, raw error, CSS class, account, page text or screenshot.
async function inspect(page, selector) {
  return page.evaluate((selector) => {
    const all = (q) => Array.from(document.querySelectorAll(q));
    const visible = (el) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return (
        style.visibility !== 'hidden' &&
        style.display !== 'none' &&
        Number(style.opacity) > 0 &&
        rect.width > 0 &&
        rect.height > 0
      );
    };
    const count = (q) => all(q).filter(visible).length;
    const hidden = (q) => all(q).filter((el) => getComputedStyle(el).display === 'none').length;
    const route = location.pathname;
    const loginRoute = /\/(?:website-login|signin|login|newlogin|passport)(?:\/|$)/i.test(route);
    const controls = count(
      '[id^="login-full-panel-"] > *, .xhs-login-modal, .login-container, .signFlowModal, .bili-mini-login, .login-popup',
    );
    const restriction =
      /安全验证|安全限制|访问异常|异常访问|请完成验证|验证码中间页|当前笔记暂时无法浏览|Access Denied|403 Forbidden/i.test(
        document.title + ' ' + (document.body?.innerText ?? '').slice(0, 1200),
      ) || /\/(?:captcha|verify|security-check)(?:\/|$)/i.test(route);
    return {
      loginRoute,
      controls,
      restriction,
      content: count(selector),
      visibleVideos: count(
        'video:not(header *, .header-ui *), [data-e2e="feed-active-video"] video, .modalPlayer.xgplayer video',
      ),
      playing: all(
        'video:not(header *, .header-ui *), [data-e2e="feed-active-video"] video, .modalPlayer.xgplayer video',
      ).filter((v) => visible(v) && !v.paused && v.readyState >= 2).length,
      hidden: hidden(
        '[data-wumen-hidden], [data-wumen-live-hidden], [data-wumen-gate-login], [data-wumen-gate-promo], [data-wumen-player-hidden]',
      ),
      liveFiltered: hidden('[data-wumen-live-hidden]'),
      selectable: all('[data-wumen-copy]').filter(
        (el) => visible(el) && getComputedStyle(el).userSelect === 'text',
      ).length,
      marked: all(
        '[data-wumen-hidden],[data-wumen-copy],[data-wumen-scroll],[data-wumen-live-hidden],[data-wumen-gate-login],[data-wumen-gate-promo],[data-wumen-player-hidden],[data-wumen-restricted]',
      ).length,
    };
  }, selector);
}

async function diagnostics(worker, site) {
  return worker.evaluate(async (site) => {
    const [tab] = await globalThis.chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id) return null;
    const ping = await globalThis.chrome.tabs
      .sendMessage(tab.id, { type: 'wumen:ping' })
      .catch(() => null);
    if (!ping?.ok || ping.siteId !== site) return null;
    const reply = await globalThis.chrome.tabs
      .sendMessage(tab.id, { type: 'wumen:get-diagnostics' })
      .catch(() => null);
    const d = reply?.diagnostics;
    if (!d) return null;
    const gate = d.gate?.gateType;
    return {
      running: ping.running === true && d.running === true,
      generation: d.corePerformance?.generation ?? null,
      gate: [
        'none',
        'app-promo',
        'soft-login',
        'auth-required',
        'captcha',
        'risk-control',
        'paywall',
        'geo-restriction',
      ].includes(gate)
        ? gate
        : 'unknown',
      restricted: d.status === 'restricted',
      ready: d.corePerformance?.pageState ? d.corePerformance.pageState === 'ready' : null,
      errors: d.errors?.length ?? 0,
      matched: d.ruleStats?.reduce((n, r) => n + r.matched, 0) ?? 0,
      adMatches:
        d.ruleStats
          ?.filter((r) => /-ad[s-]|-sponsored/.test(r.ruleId))
          .reduce((n, r) => n + r.matched, 0) ?? 0,
      loginMatches:
        d.ruleStats?.filter((r) => /-login-/.test(r.ruleId)).reduce((n, r) => n + r.matched, 0) ??
        0,
      promoMatches:
        d.ruleStats?.filter((r) => /-app-/.test(r.ruleId)).reduce((n, r) => n + r.matched, 0) ?? 0,
      observers: d.resourceCounters?.mutationObservers ?? null,
    };
  }, site);
}

async function playback(page) {
  const video = page.locator('.bpx-player-container video:visible').first();
  const control = page.locator('.bpx-player-ctrl-play:visible').first();
  const result = { status: 'BLOCKED' };
  try {
    await video.hover({ timeout: 3500 });
    const initial = await video.evaluate((el) => el.paused);
    const change = async (paused) => {
      await control.click({ timeout: 3000 });
      await page.waitForTimeout(1300);
      return video.evaluate(
        (el, desired) => el.paused === desired && (desired || el.readyState >= 2),
        paused,
      );
    };
    result.changed = await change(!initial);
    if (result.changed) result.restored = await change(initial);
    if (result.restored) result.status = 'LIVE_OBSERVED';
  } catch {
    /* A covered control remains blocked. Never force an interaction. */
  }
  return result;
}

async function pauseResume(worker, page, site, selector) {
  // Drive the production settings observer in the disposable profile. Avoid
  // browser permission prompts or edits to the user's installed extension.
  const set = (enabled) =>
    worker.evaluate(
      async ({ site, enabled }) => {
        const key = 'wumen.settings.v2';
        const entry = (await globalThis.chrome.storage.local.get(key))[key] ?? {
          schemaVersion: 2,
          sites: {},
        };
        entry.sites[site] = { ...entry.sites[site], enabled };
        await globalThis.chrome.storage.local.set({ [key]: entry });
      },
      { site, enabled },
    );
  let clean = false;
  try {
    await set(false);
    await page.waitForTimeout(800);
    const paused = await diagnostics(worker, site);
    const dom = await inspect(page, selector);
    clean = paused?.running === false && paused.observers === 0 && dom.marked === 0;
  } finally {
    await set(true);
  }
  await page.waitForTimeout(1200);
  const active = await diagnostics(worker, site);
  const restored = await inspect(page, selector);
  return {
    clean,
    resumed: active?.running === true && active.observers === 1,
    visible: restored.content > 0,
    markersAfter: restored.marked,
  };
}

function allowed(page, origin, site) {
  const url = new URL(page.url());
  return url.origin === origin || (site === 'rednote' && url.origin === 'https://rednote.com');
}

async function measure(page, worker, site, target, surface, url) {
  const result = { site, surface, status: 'BLOCKED', http: null };
  try {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35000 });
    result.http = response?.status() ?? null;
    await page.waitForTimeout(site === 'douyin' ? 18000 : 6500);
    if (!allowed(page, new URL(url).origin, site)) return { ...result, reason: 'origin-changed' };
    const selector = target.selectors[surface];
    result.dom = await inspect(page, selector);
    result.adapter = await diagnostics(worker, site);
    const d = result.dom,
      a = result.adapter;
    if (!result.http || result.http >= 400) result.reason = 'http';
    else if (
      d.restriction ||
      a?.restricted ||
      ['captcha', 'risk-control', 'paywall', 'geo-restriction'].includes(a?.gate)
    )
      result.reason = 'restriction';
    else if (d.loginRoute || d.controls || a?.gate === 'auth-required') result.reason = 'login';
    else if (!a?.running || a.errors) result.reason = 'runtime';
    else if (
      surface === 'search' &&
      !/search|weibo|^\/all(?:\/|$)/i.test(new URL(page.url()).pathname)
    )
      result.reason = 'route-changed';
    else if (!d.content) result.reason = 'target-not-visible';
    else {
      result.status = 'LIVE_OBSERVED';
      result.effect = d.hidden || d.selectable ? 'LIVE_OBSERVED' : 'NOT_EXECUTED';
    }
  } catch (error) {
    result.reason =
      error?.name === 'TimeoutError'
        ? 'timeout'
        : /net::ERR_/.test(error?.message ?? '')
          ? 'network'
          : 'navigation-or-sampling';
  }
  return result;
}

async function readDetail(page, worker, site, target, before) {
  const sample = { site, surface: 'detail', status: 'BLOCKED', http: null };
  if (before.status !== 'LIVE_OBSERVED') return { ...sample, reason: 'feed-blocked' };
  try {
    const link = page.locator(target.link).filter({ visible: true }).first();
    if (!(await link.count())) return { ...sample, reason: 'no-visible-link' };
    const safe = await link.evaluate((el, site) => {
      const url = new URL(el.href);
      return (
        url.origin === location.origin &&
        el.target !== '_blank' &&
        (site === 'weibo'
          ? /^\/(?:detail|\d+)\/[a-z0-9]+/i
          : /^\/(?:zh\/|en\/)?(?:explore|discovery\/item)\/[a-z0-9]+/i
        ).test(url.pathname)
      );
    }, site);
    if (!safe) return { ...sample, reason: 'no-local-link' };
    await link.click({ timeout: 4500 });
    await page.waitForTimeout(6000);
    if (!allowed(page, target.origin, site)) return { ...sample, reason: 'origin-changed' };
    sample.dom = await inspect(page, target.selectors.detail);
    sample.adapter = await diagnostics(worker, site);
    if (sample.dom.loginRoute || sample.dom.controls || sample.adapter?.gate === 'auth-required')
      return { ...sample, reason: 'login' };
    if (sample.dom.restriction || sample.adapter?.restricted)
      return { ...sample, reason: 'restriction' };
    if (!sample.dom.content || !sample.adapter?.running || sample.adapter.errors)
      return { ...sample, reason: 'target-not-visible' };
    if (site === 'rednote' || site === 'xiaohongshu') {
      // Validate reversible marker ownership on the article itself.
      sample.lifecycle = await pauseResume(worker, page, site, target.selectors.detail);
    }
    return {
      ...sample,
      status: 'LIVE_OBSERVED',
      routeGenerationChanged: sample.adapter.generation > before.adapter.generation,
      effect: sample.dom.hidden || sample.dom.selectable ? 'LIVE_OBSERVED' : 'NOT_EXECUTED',
    };
  } catch {
    return { ...sample, reason: 'native-link-unavailable' };
  }
}

async function runSite([site, target]) {
  const browser = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    locale: 'zh-CN',
    viewport: { width: 1440, height: 900 },
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  try {
    payload.browser = browser.browser()?.version() ?? 'unknown';
    const worker =
      browser.serviceWorkers()[0] ??
      (await browser.waitForEvent('serviceworker', { timeout: 20000 }));
    let toggled = false;
    const record = (sample) => {
      payload.samples.push(sample);
      persist();
      console.info(sample.site, sample.surface, sample.status, sample.reason ?? '');
    };
    for (const [surface, route] of Object.entries(target.paths)) {
      if (only && !only.includes(site + '.' + surface)) continue;
      const page = await browser.newPage();
      try {
        const sample = await measure(
          page,
          worker,
          site,
          target,
          surface,
          new URL(route, target.origin).href,
        );
        if (sample.status === 'LIVE_OBSERVED') {
          if (site === 'bilibili' && surface === 'detail') sample.playback = await playback(page);
          if (!toggled) {
            try {
              sample.lifecycle = await pauseResume(worker, page, site, target.selectors[surface]);
              toggled = true;
            } catch {
              sample.lifecycle = { status: 'BLOCKED' };
            }
          }
          try {
            const offset = await page.evaluate(() => window.scrollY);
            await page.mouse.wheel(0, 620);
            await page.waitForTimeout(1200);
            sample.scrolled = await page.evaluate((y) => window.scrollY !== y, offset);
            sample.visibleAfterScroll = (await inspect(page, target.selectors[surface])).content;
          } catch {
            sample.scrolled = null;
          }
        }
        record(sample);
        if (surface === 'feed' && target.link)
          record(await readDetail(page, worker, site, target, sample));
      } finally {
        await page.close().catch(() => {});
      }
    }
  } finally {
    await browser.close();
  }
}

const queue = Object.entries(targets).filter(
  ([site, target]) =>
    !only || Object.keys(target.paths).some((key) => only.includes(site + '.' + key)),
);
if (!queue.length) throw new Error('Expected an existing public site.surface combination');
async function next() {
  while (queue.length) {
    const entry = queue.shift();
    try {
      await runSite(entry);
    } catch {
      console.error(entry[0], 'browser-unavailable');
      process.exitCode = 1;
    }
  }
}
await Promise.all([next(), next()]);
persist();
