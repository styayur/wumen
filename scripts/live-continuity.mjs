// Supplemental anonymous observations for an unpacked Chromium release.
// No interception, site API calls, injected fixtures or logged page/media identifiers.
// Run: node scripts/live-continuity.mjs --extension=.output/chrome-mv3 --out=.cache/continuity.json
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { buildEvidence } from './build-evidence.mjs';
import { protectedRoute, targets } from './public-targets.mjs';

const { values } = parseArgs({
  options: {
    extension: { type: 'string' },
    out: { type: 'string' },
    only: { type: 'string' },
    'native-close': { type: 'boolean' },
  },
});
if (!values.extension || !values.out) throw new Error('Specify --extension=DIR and --out=FILE');
const extension = path.resolve(values.extension);
const sample = '7710845137894608147';
const probes = [
  ['douyin', 'video', 'www.douyin.com/video/' + sample],
  ['douyin', 'modal', 'www.douyin.com/jingxuan?modal_id=' + sample],
  ['bilibili', 'video', targets.bilibili[0]],
  ['zhihu', 'answer', targets.zhihu[0]],
  ['youtube', 'watch', 'www.youtube.com/watch?v=jNQXAC9IVRw'],
  ['tiktok', 'feed', targets.tiktok[0]],
].filter(([id]) => !values.only || values.only.split(',').includes(id));
if (!probes.length) throw new Error('No matching continuity sites');
const result = {
  startedAt: new Date().toISOString(),
  build: buildEvidence(extension),
  samples: [],
};
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  locale: 'zh-CN',
  headless: true,
  viewport: { width: 1440, height: 900 },
  args: [
    '--mute-audio',
    '--disable-extensions-except=' + extension,
    '--load-extension=' + extension,
  ],
});
result.browser = context.browser()?.version();
function persist() {
  mkdirSync(path.dirname(values.out), { recursive: true });
  writeFileSync(values.out, JSON.stringify(result, null, 2) + '\n');
}
async function state(page, host) {
  const url = new URL(page.url());
  if (url.protocol !== 'https:' || url.host !== host || protectedRoute(url.pathname))
    return 'redirect';
  return page.evaluate(() => {
    const visible = (el) =>
      !!el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
    if (
      /captcha|verify|sign in|robot|登录|验证码|安全验证|访问异常|访问受限|安全中心/i.test(
        document.title,
      )
    )
      return 'guarded';
    const selectors = [
      'dialog[open]',
      '[role=dialog]',
      '[aria-modal=true]',
      '#login-panel',
      '[id^=login-full-panel-] > *',
      '.bili-mini-login',
      '.signFlowModal',
      'input[type=password]',
      'iframe[src*="captcha"]',
      '[data-sitekey]',
      '#captcha_container',
      '.geetest_panel',
      '.paywall',
      '.vip-limit',
      '[data-wumen-restricted]:not([hidden])',
      '.ytp-error',
      '.ad-showing',
      '[data-e2e="login-modal"]',
    ];
    if ([...document.querySelectorAll(selectors.join(','))].some(visible)) return 'overlay';
    if (document.hidden || !document.hasFocus()) return 'background';
    return null;
  });
}
async function diagnostics(worker, host) {
  return worker
    .evaluate(async (host) => {
      const api = globalThis.chrome;
      const [tab] = await api.tabs.query({ active: true, currentWindow: true });
      if (!tab?.url || new URL(tab.url).hostname !== host) return null;
      const d = (await api.tabs.sendMessage(tab.id, { type: 'wumen:get-diagnostics' }))
        ?.diagnostics;
      return d
        ? {
            site: d.siteId,
            running: d.running,
            status: d.status,
            page: d.corePerformance?.pageType,
            availability: d.availability,
            gate: d.gate?.gateType,
            errors: d.errors.length,
            listeners: d.resourceCounters?.eventListeners,
          }
        : null;
    }, host)
    .catch(() => null);
}

async function observeMedia(page, host, row) {
  const candidates = await page.locator('video').elementHandles();
  if (candidates.length > 24) return 'too-many-media';
  const playing = [];
  for (const el of candidates) {
    if (
      await el.evaluate((v) => {
        const r = v.getBoundingClientRect();
        return (
          !v.paused &&
          !v.ended &&
          v.readyState >= 2 &&
          r.width > 128 &&
          r.height > 90 &&
          r.top < innerHeight &&
          r.bottom > 0
        );
      })
    )
      playing.push(el);
  }
  row.media = { count: candidates.length, visiblePlaying: playing.length };
  if (playing.length !== 1) return 'no-unique-playing-video';
  const video = playing[0];
  const sampleMedia = () =>
    video.evaluate((v) => ({
      present: v.isConnected,
      paused: v.paused,
      time: v.currentTime,
      volume: v.volume,
      muted: v.muted,
      rate: v.playbackRate,
    }));
  const first = await sampleMedia();
  await page.waitForTimeout(750);
  const before = await sampleMedia();
  row.media.progressing = before.present && before.time > first.time && !before.paused;
  if (!row.media.progressing) return 'no-progress';
  const playerFocused = () =>
    video.evaluate((v) => {
      const focus = document.activeElement;
      return (
        v.isConnected &&
        !!focus &&
        focus.contains(v) &&
        !focus.closest('form,button,input,select,textarea,a[href],[role=button],[contenteditable]')
      );
    });
  const block = await state(page, host);
  if (block) return block;
  if (!(await playerFocused())) return 'focus';
  await page.keyboard.press('Space');
  await page.waitForTimeout(700);
  const paused = await sampleMedia();
  row.media.paused = paused.present && paused.paused;
  if (!row.media.paused || (await state(page, host)) || !(await playerFocused()))
    return 'pause-unconfirmed-or-guarded';
  await page.keyboard.press('Space');
  await page.waitForTimeout(950);
  const resumed = await sampleMedia();
  row.media.resumed = resumed.present && !resumed.paused && resumed.time > paused.time;
  row.media.preferencesPreserved = ['muted', 'volume', 'rate'].every(
    (key) => first[key] === resumed[key],
  );
  if (!row.media.resumed || (await state(page, host))) return 'resume-unconfirmed-or-guarded';
  await video.hover({ timeout: 1800 }).catch(() => {});
  const button = page.locator(
    '.xgplayer-fullscreen:visible,.bpx-player-ctrl-full:visible,button.ytp-fullscreen-button:visible,button[aria-label="全屏"]:visible',
  );
  if ((await button.count()) !== 1 || (await state(page, host)))
    return 'no-unique-fullscreen-control';
  await button.click({ timeout: 2000 });
  await page.waitForTimeout(650);
  row.media.fullscreen = await video.evaluate(
    (v) => document.fullscreenElement?.contains(v) ?? false,
  );
  if (!row.media.fullscreen) return 'fullscreen-unconfirmed';
  await page.keyboard.press('Escape');
  await page.waitForTimeout(550);
  row.media.escapeExitedFullscreen = await page.evaluate(() => !document.fullscreenElement);
  // A synthetic Escape can be delivered to page code only. Exercise the
  // platform's own toggle separately and retain the original result.
  if (!row.media.escapeExitedFullscreen && !(await state(page, host))) {
    await video.hover({ timeout: 1800 }).catch(() => {});
    if (
      (await button.count()) === 1 &&
      (await button.evaluate((b) => document.fullscreenElement?.contains(b)))
    ) {
      await button.click({ timeout: 2000 });
      await page.waitForTimeout(550);
    }
  }
  row.media.exitedFullscreen = await page.evaluate(() => !document.fullscreenElement);
  const final = await sampleMedia();
  row.media.preferencesAfterFullscreen =
    final.present && ['muted', 'volume', 'rate'].every((key) => first[key] === final[key]);
  if (!row.media.preferencesPreserved || !row.media.preferencesAfterFullscreen)
    return 'preferences-changed';
  return row.media.exitedFullscreen ? null : 'fullscreen-exit-unconfirmed';
}

// Optional tester action, separate from Wumen's automatic handling. Mirror
// the reviewed close-icon geometry from live-douyin-deep at this viewport.
async function closeKnownInvitation(page) {
  const panel = page.locator('[id^="login-full-panel-"]:visible');
  if (
    (await panel.count()) !== 1 ||
    (await page
      .locator(
        'input[type=password]:visible,[data-sitekey]:visible,#captcha_container:visible,iframe[src*="captcha"]:visible',
      )
      .count())
  )
    return false;
  const icon = panel.locator('svg').first();
  if (!(await icon.count())) return false;
  const box = await icon.boundingBox();
  if (
    !box ||
    Math.abs(box.x - 1024) > 3 ||
    Math.abs(box.y - 230) > 3 ||
    Math.abs(box.width - 37) > 3 ||
    Math.abs(box.height - 37) > 3 ||
    (await icon.evaluate((el) => !!el.closest('a,form')))
  )
    return false;
  await icon.click({ timeout: 2000 });
  await panel.waitFor({ state: 'hidden', timeout: 5000 });
  await page.waitForTimeout(1800);
  return true;
}

async function visit(page, worker, row, route) {
  const host = new URL('https://' + route).host;
  const open = async (dest) => {
    const response = await page.goto(dest, { waitUntil: 'domcontentloaded', timeout: 30000 });
    row.http = response?.status();
    await page.waitForTimeout(6000);
    const block = await state(page, host);
    if (block === 'redirect') return block;
    row.diagnostics = await diagnostics(worker, host);
    row.mediaAtLoad = await page.evaluate(() => {
      const media = [...document.querySelectorAll('video')];
      return {
        count: media.length,
        ready: media.filter((v) => v.readyState >= 2).length,
        playing: media.filter((v) => !v.paused && !v.ended).length,
      };
    });
    return block;
  };
  let blocked = await open('https://' + route);
  if (
    blocked === 'overlay' &&
    values['native-close'] &&
    row.site === 'douyin' &&
    row.diagnostics?.gate === 'auth-required'
  ) {
    row.testerClosedInvitation = await closeKnownInvitation(page);
    if (row.testerClosedInvitation) {
      row.beforeDismiss = row.diagnostics;
      row.diagnostics = await diagnostics(worker, host);
      blocked = await state(page, host);
    }
  }
  if (blocked) return blocked;
  if (row.site === 'bilibili') {
    // Prefer a public science card and exclude promotions and music links.
    const link = await page.evaluate(() => {
      let first = null;
      for (const a of document.querySelectorAll('.bili-video-card a[href*="/video/BV"]')) {
        const url = new URL(a.href, location.href);
        const card = a.closest('.bili-video-card');
        const title = card.querySelector('h3')?.textContent?.trim() || a.getAttribute('title');
        if (
          url.origin === location.origin &&
          /^\/video\/BV\w+\/?$/.test(url.pathname) &&
          title &&
          !/音乐|演奏|演唱|曲|歌|唱|MV|music/i.test(title) &&
          a.getClientRects().length &&
          !card.querySelector('.bili-video-card__info--ad') &&
          !a.closest('[data-wumen-hidden],[data-promoted]')
        ) {
          first ??= url.origin + url.pathname;
          if (
            /科技|科学|数学|物理|化学|航天|地球|宇宙|科普|太空|计算机|天文|自然|代码|编程|历史/.test(
              title,
            )
          )
            return url.origin + url.pathname;
        }
      }
      return first;
    });
    if (!link) return 'no-public-video-link';
    blocked = await open(link);
    if (blocked) return blocked;
  }
  const d = row.diagnostics;
  if (
    !d?.running ||
    d.site !== row.site ||
    d.status !== 'running' ||
    d.errors ||
    !['player', 'detail', 'feed', 'home'].includes(d.page) ||
    !['AVAILABLE', 'PARTIAL'].includes(d.availability?.state)
  )
    return 'unconfirmed-or-restricted';
  if (row.site === 'zhihu') {
    const body = page.locator('.RichText:visible,.AnswerItem:visible');
    if (!(await body.count())) return 'no-readable-answer';
    const top = await page.evaluate(() => scrollY);
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(850);
    row.scrolled = (await page.evaluate(() => scrollY)) > top;
    return row.scrolled ? null : 'scroll-unconfirmed';
  }
  return observeMedia(page, host, row);
}

try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await worker.evaluate(
    async (sites) => {
      await globalThis.chrome.storage.local.set({
        'wumen.settings.v2': {
          schemaVersion: 2,
          sites: Object.fromEntries(
            sites.map((site) => [site, { enabled: true, features: { continuity: true } }]),
          ),
        },
      });
    },
    probes.map(([site]) => site),
  );
  for (const [site, surface, route] of probes) {
    const row = { site, surface, at: new Date().toISOString() };
    const page = await context.newPage();
    const timer = setTimeout(() => {
      row.stop = 'timeout';
      void page.close().catch(() => {});
    }, 90_000);
    try {
      const stop = await visit(page, worker, row, route);
      row.stop ??= stop;
    } catch (e) {
      row.stop ??=
        e.name === 'TimeoutError'
          ? 'timeout'
          : (/net::(ERR_[A-Z_]+)/.exec(e.message)?.[1] ?? 'probe-error');
    } finally {
      clearTimeout(timer);
      await page.close().catch(() => {});
      result.samples.push(row);
      persist();
      console.info(site, surface, row.stop ?? 'observed');
    }
  }
  result.measuredAt = new Date().toISOString();
  result.endBuild = buildEvidence(extension);
  persist();
  if (result.build.buildSha256 !== result.endBuild.buildSha256)
    throw new Error('Build changed during observation');
} finally {
  await context.close();
}
