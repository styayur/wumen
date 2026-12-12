// Isolated, signed-out, top-level Chromium. No request interception or injected site fixtures.
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    extension: { type: 'string' },
    out: { type: 'string' },
    interact: { type: 'boolean' },
  },
});
if (!values.extension || !values.out)
  throw new Error('Specify --extension=DIR --out=FILE [--interact]');
const extension = path.resolve(values.extension);
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  locale: 'zh-CN',
  viewport: { width: 1440, height: 900 },
  args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
});
const out = {
  date: new Date().toISOString(),
  browser: context.browser()?.version(),
  contentSHA256: createHash('sha256')
    .update(readFileSync(path.join(extension, 'content-scripts/wumen.js')))
    .digest('hex'),
  result: 'BLOCKED',
  samples: [],
};
let stage = 'startup';
try {
  const sw =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent('serviceworker', { timeout: 15000 }));
  const page = await context.newPage();
  const active = '[data-e2e="feed-active-video"]';
  const clear = active + ' xg-icon.xgplayer-immersive-switch-setting button.xg-switch';
  const dan =
    active +
    ' [data-e2e="danmaku-container"] > div > div:first-child > span[data-popupid][aria-describedby]';
  const login = page.locator('[id^="login-full-panel-"]');
  const guide = page.locator('[data-e2e="recommend-guide-mask"]');
  const sample = async (label) => {
    const state = await page.evaluate(
      ({ active, clear, dan }) => {
        const root = document.querySelector(active),
          c = document.querySelector(clear),
          d = document.querySelector(dan),
          v = root?.querySelector('video');
        const tip = d?.querySelector('[role="tooltip"].danmu-switch-box')?.textContent?.trim();
        const oldDan =
          '[data-e2e="danmaku-switch"],[data-e2e="danmaku-setting-switch"],.danmaku-switch [role="switch"]';
        return {
          modal: new URL(location.href).searchParams.has('modal_id'),
          players: document.querySelectorAll('.xgplayer').length,
          active: document.querySelectorAll(active).length,
          legacyDan: document.querySelectorAll(oldDan).length,
          header: !!root?.closest('header,.header-ui'),
          ariaChecked: c?.getAttribute('aria-checked') === 'true',
          clearButton: c?.classList.contains('xg-switch-checked'),
          clearPlayer: c?.closest('.xgplayer')?.classList.contains('immersive-player-switch-on'),
          translated: c ? getComputedStyle(c, '::after').transform !== 'none' : null,
          icon:
            d?.querySelector('rect')?.getAttribute('x') === '15.691'
              ? 'off'
              : d?.querySelector('rect')?.getAttribute('x') === '18'
                ? 'on'
                : 'unknown',
          tooltip: tip?.startsWith('打开弹幕')
            ? 'off'
            : tip?.startsWith('关闭弹幕')
              ? 'on'
              : 'unknown',
          nativeVideo: !!v,
          playing: v ? !v.paused : null,
          rate: v?.playbackRate,
          volume: v?.volume,
          muted: v?.muted,
          controls: [
            '.xgplayer-volume',
            '.xgplayer-progress',
            '.xgplayer-texttrack',
            '.xgplayer-playback-setting',
            '.xgplayer-fullscreen',
          ].map((q) => !!root?.querySelector(q)),
          hidden: root?.querySelectorAll('[data-wumen-player-hidden]').length,
          affectedNative: root?.querySelectorAll(
            'video[data-wumen-hidden],[data-e2e=video-desc][data-wumen-hidden],[data-e2e=video-player-digg][data-wumen-hidden]',
          ).length,
        };
      },
      { active, clear, dan },
    );
    const diag = await sw.evaluate(async () => {
      const tab = (await globalThis.chrome.tabs.query({})).find((t) =>
        t.url?.startsWith('https://www.douyin.com/'),
      );
      if (!tab) return null;
      const d = (
        await globalThis.chrome.tabs.sendMessage(tab.id, { type: 'wumen:get-diagnostics' })
      )?.diagnostics;
      if (!d) return null;
      return {
        enabled: d.siteEnabled,
        running: d.running,
        status: d.status,
        errors: d.errors.length,
        player: d.player,
        gate: d.gate?.gateType,
        loginIntent: d.gate?.userInitiated,
        gateAllowed: d.corePerformance?.gateAllowed,
        page: d.corePerformance?.pageType,
        ready: d.corePerformance?.pageState,
        generation: d.corePerformance?.generation,
      };
    });
    const row = { label, ...state, diag };
    out.samples.push(row);
    return row;
  };
  stage = 'navigation';
  const response = await page.goto('https://www.douyin.com/jingxuan?modal_id=7715442131309693178', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  out.http = response?.status();
  stage = 'player mount';
  await page.waitForSelector(clear, { timeout: 55000 });
  await page.waitForTimeout(4500);
  await sample('mounted');
  if (values.interact) {
    // The visible X on the observed 1440x900 desktop modal only. If its
    // position, role or size changes, stop for a manual check.
    if (await login.count()) {
      stage = 'native dismiss';
      const close = login.locator('svg').first(),
        box = await close.boundingBox();
      if (
        !box ||
        Math.abs(box.x - 1024) > 3 ||
        Math.abs(box.y - 230) > 3 ||
        Math.abs(box.width - 37) > 3
      )
        throw new Error('unknown layout');
      await close.click({ timeout: 5000 });
      await login.waitFor({ state: 'hidden', timeout: 8000 });
    }
    await page.waitForTimeout(1200);
    if (await guide.count()) {
      stage = 'onboarding';
      const ack = guide.getByText(/我知道了|知道了|下一步|我已知晓/).first();
      await ((await ack.count()) ? ack : guide).click({ timeout: 4000 });
    }
    stage = 'active controls';
    await page.waitForSelector(dan, { timeout: 28000 });
    await page.locator(dan).hover({ timeout: 6000 });
    await page.waitForTimeout(2400);
    const initial = await sample('defaults');
    const applied = (row) =>
      row.clearButton === true &&
      row.clearPlayer === true &&
      row.translated &&
      row.icon === 'off' &&
      row.diag?.running &&
      row.diag?.gateAllowed &&
      row.diag?.errors === 0 &&
      row.nativeVideo &&
      row.affectedNative === 0;
    if (initial.tooltip === 'unknown' || initial.icon === 'unknown' || !initial.diag?.running)
      throw new Error('incomplete evidence');
    if (!applied(initial) || initial.tooltip !== 'off') {
      out.result = 'FAIL';
      throw new Error('defaults');
    }
    const pause = async (enabled) => {
      await sw.evaluate(
        async (enabled) =>
          globalThis.chrome.storage.local.set({
            'wumen.settings.v2': {
              schemaVersion: 2,
              sites: { douyin: { enabled, features: { player: true } } },
            },
          }),
        enabled,
      );
      await page.waitForTimeout(1800);
    };
    stage = 'pause';
    await pause(false);
    const paused = await sample('pause');
    await pause(true);
    const resumed = await sample('resume');
    stage = 'manual choices';
    await page.locator(dan).click({ timeout: 5000 });
    await page.locator(clear).click({ timeout: 5000 });
    await page.waitForTimeout(1400);
    const user = await sample('trusted');
    const next = [];
    for (let n = 1; n <= 2; n++) {
      stage = 'next ' + n;
      const previous = await page.locator(active).elementHandle();
      await page.keyboard.press('ArrowDown');
      await page.waitForFunction(
        (prev) => !prev.isConnected || prev.getAttribute('data-e2e') !== 'feed-active-video',
        previous,
        { timeout: 12000 },
      );
      await previous.dispose();
      await page.waitForSelector(dan, { timeout: 18000 });
      await page.waitForTimeout(2200);
      next.push(await sample('next-' + n));
    }
    const kept = (row) =>
      !row.clearButton &&
      !row.clearPlayer &&
      row.icon === 'on' &&
      row.diag?.player?.immersive === 'user' &&
      row.diag?.player?.danmaku === 'user' &&
      row.affectedNative === 0 &&
      row.nativeVideo;
    out.checks = {
      defaults: applied(initial),
      pause:
        paused.diag?.running === false &&
        !paused.clearButton &&
        !paused.clearPlayer &&
        paused.icon === 'on' &&
        paused.hidden === 0,
      resume: applied(resumed),
      native:
        initial.controls.every(Boolean) &&
        initial.rate === resumed.rate &&
        initial.volume === resumed.volume &&
        initial.muted === resumed.muted,
      choices: kept(user),
      consecutive: next.every(kept),
    };
    out.result = Object.values(out.checks).every(Boolean) ? 'PASS' : 'FAIL';
  } else out.result = 'LIVE_OBSERVED';
} catch {
  out.stoppedAt = stage;
} finally {
  await context.close();
  writeFileSync(values.out, JSON.stringify(out, null, 2) + '\n');
  console.info(out.result, out.stoppedAt ?? out.checks);
  if (out.result === 'FAIL') process.exitCode = 1;
}
