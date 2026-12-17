// Isolated, signed-out Chromium. Observes native Douyin feed switching through
// Playwright input only; no request interception, API calls or injected fixtures.
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    extension: { type: 'string' },
    out: { type: 'string' },
    switches: { type: 'string', default: '10' },
  },
});
if (!values.extension || !values.out)
  throw new Error('Specify --extension=DIR --out=FILE [--switches=10]');
const extension = path.resolve(values.extension);
const switches = Math.max(1, Math.min(20, Number(values.switches) || 10));
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  locale: 'zh-CN',
  viewport: { width: 1440, height: 900 },
  args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
});
const ACTIVE = '[data-e2e="feed-active-video"]';
const CLEAR = ACTIVE + ' xg-icon.xgplayer-immersive-switch-setting button.xg-switch';
const DAN =
  ACTIVE +
  ' [data-e2e="danmaku-container"] > div > div:first-child > span[tabindex="0"][aria-describedby][data-popupid]';
const out = {
  date: new Date().toISOString(),
  browser: context.browser()?.version(),
  contentSHA256: createHash('sha256')
    .update(readFileSync(path.join(extension, 'content-scripts/wumen.js')))
    .digest('hex'),
  result: 'BLOCKED',
  switches,
  samples: [],
  failures: [],
  blocked: [],
};

function block(scope) {
  if (!out.blocked.includes(scope)) out.blocked.push(scope);
}

const hash = (value) =>
  value ? createHash('sha256').update(value).digest('hex').slice(0, 16) : null;
let stage = 'startup';
let page;
let worker;

function fail(scope, reason) {
  out.failures.push({ scope, reason });
}

async function snapshot(label) {
  const dom = await page.evaluate(() => {
    const probe = window.__wumenProbe;
    if (!probe) return null;
    return probe.snap();
  });
  const diag = await worker.evaluate(async () => {
    const tab = (await globalThis.chrome.tabs.query({})).find((t) =>
      t.url?.startsWith('https://www.douyin.com/'),
    );
    if (!tab) return null;
    const d = (await globalThis.chrome.tabs.sendMessage(tab.id, { type: 'wumen:get-diagnostics' }))
      ?.diagnostics;
    if (!d) return null;
    return {
      running: d.running,
      status: d.status,
      errors: d.errors.length,
      player: d.player,
      gate: d.gate?.gateType,
      userInitiated: d.gate?.userInitiated,
      gateAllowed: d.corePerformance?.gateAllowed,
      page: d.corePerformance?.pageType,
      generation: d.corePerformance?.generation,
      applyCount: d.applyCount,
      surfaceChanges: d.player?.surfaceChanges,
    };
  });
  const row = { label, ...dom, diag };
  out.samples.push(row);
  persist();
  return row;
}

function persist() {
  mkdirSync(path.dirname(values.out), { recursive: true });
  writeFileSync(values.out, JSON.stringify(out, null, 2) + '\n');
}

function settled(state) {
  return state === 'applied' || state === 'matched';
}

function enhanced(row) {
  return (
    row?.clearButton === true &&
    row?.clearPlayer === true &&
    row?.danState === false &&
    row?.danInActive === true &&
    settled(row?.diag?.player?.immersive) &&
    settled(row?.diag?.player?.danmaku) &&
    row?.diag?.errors === 0 &&
    row?.nativeVideo === true &&
    row?.affectedNative === 0
  );
}

function restored(row) {
  return (
    row?.clearButton === false &&
    row?.clearPlayer === false &&
    row?.danState === true &&
    row?.diag?.player?.immersive === 'blocked' &&
    row?.diag?.player?.danmaku === 'blocked' &&
    row?.diag?.errors === 0
  );
}

function userKept(row) {
  const danUser = row?.diag?.player?.danmaku === 'user' && row?.danState === true;
  const danDefault =
    row?.danState === false &&
    (row?.diag?.player?.danmaku === 'matched' || row?.diag?.player?.danmaku === 'applied');
  const danProbed =
    out.danmakuUser !== 'OBSERVED' &&
    (danDefault ||
      (row?.danState === true &&
        ['user', 'unconfirmed', 'unreadable'].includes(row?.diag?.player?.danmaku)));
  return (
    row?.clearButton === false &&
    row?.clearPlayer === false &&
    row?.diag?.player?.immersive === 'user' &&
    (out.danmakuUser === 'OBSERVED' ? danUser : danProbed)
  );
}

async function installProbe() {
  await page.evaluate(() => {
    const active = '[data-e2e="feed-active-video"]';
    const clear = active + ' xg-icon.xgplayer-immersive-switch-setting button.xg-switch';
    const dan =
      active +
      ' [data-e2e="danmaku-container"] > div > div:first-child > span[tabindex="0"][aria-describedby][data-popupid]';
    const probe = {
      seq: 0,
      ids: new WeakMap(),
      lastSig: null,
      clicks: { clear: 0, danmaku: 0, trusted: 0 },
    };
    const id = (el) => {
      if (!el) return null;
      let value = probe.ids.get(el);
      if (!value) {
        value = ++probe.seq;
        probe.ids.set(el, value);
      }
      return value;
    };
    const digest = (value) => {
      let h = 2166136261;
      for (let i = 0; i < value.length; i += 1) {
        h ^= value.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return (h >>> 0).toString(16).padStart(8, '0');
    };
    const state = (el) => {
      if (!el) return null;
      const checked = el.getAttribute('aria-checked') ?? el.getAttribute('aria-pressed');
      if (checked === 'true' || checked === 'false') return checked === 'true';
      const data = el.getAttribute('data-state');
      if (data === 'on' || data === 'checked') return true;
      if (data === 'off' || data === 'unchecked') return false;
      return null;
    };
    probe.snap = () => {
      const root = document.querySelector(active);
      const player = root?.closest('.xgplayer') ?? root?.querySelector('.xgplayer') ?? null;
      const video = root?.querySelector('video') ?? null;
      const clearEl = document.querySelector(clear);
      const danEl = document.querySelector(dan);
      const icon = danEl?.querySelector('[role="img"] > svg') ?? danEl?.querySelector('svg');
      const dot = icon?.querySelector('rect')?.getAttribute('x');
      const tip = danEl?.querySelector('[role="tooltip"].danmu-switch-box')?.textContent?.trim();
      const iconState =
        dot === '18'
          ? true
          : dot === '15.691'
            ? false
            : tip?.startsWith('关闭弹幕')
              ? true
              : tip?.startsWith('打开弹幕') || tip?.startsWith('开启弹幕')
                ? false
                : null;
      const danFills = icon
        ? [...icon.querySelectorAll('path')].map((p) => p.getAttribute('fill')).slice(0, 4)
        : [];
      const modal = new URL(location.href).searchParams.get('modal_id');
      return {
        path: location.pathname,
        modalHash: modal ? digest(modal) : null,
        rootId: id(root),
        playerId: id(player),
        videoId: id(video),
        clearId: id(clearEl),
        danId: id(danEl),
        activeCount: document.querySelectorAll(active).length,
        playerCount: document.querySelectorAll('.xgplayer').length,
        feedVideoCount: document.querySelectorAll('[data-e2e="feed-video"]').length,
        liveCount: document.querySelectorAll('[data-e2e="feed-live"]').length,
        rootInHeader: !!root?.closest('header, .header-ui'),
        clearButton: clearEl?.classList.contains('xg-switch-checked') ?? null,
        clearPlayer: player?.classList.contains('immersive-player-switch-on') ?? null,
        clearAria: clearEl?.getAttribute('aria-checked') ?? null,
        clearState: state(clearEl),
        danState: state(danEl) ?? iconState,
        danIconState: iconState,
        danFills,
        danIcon:
          dot === '18'
            ? 'on'
            : dot === '15.691'
              ? 'off'
              : dot
                ? 'unknown-dot'
                : icon
                  ? 'unknown'
                  : 'missing',
        danTip: tip?.startsWith('关闭弹幕')
          ? 'on'
          : tip?.startsWith('打开弹幕') || tip?.startsWith('开启弹幕')
            ? 'off'
            : tip
              ? 'other'
              : 'missing',
        danInActive: !!danEl?.closest(active),
        clearInActive: !!clearEl?.closest(active),
        nativeVideo: !!video,
        videoKey: video ? digest(video.currentSrc || video.src || '') : null,
        videoPaused: video?.paused ?? null,
        readyState: video?.readyState ?? null,
        rate: video?.playbackRate ?? null,
        volume: video?.volume ?? null,
        muted: video?.muted ?? null,
        videoControls: video?.controls ?? null,
        nativeControls: [
          '.xgplayer-volume',
          '.xgplayer-progress',
          '.xgplayer-texttrack',
          '.xgplayer-playback-setting',
          '.xgplayer-fullscreen',
          '.xgplayer-immersive-switch-setting',
        ].map((q) => !!document.querySelector(active + ' ' + q)),
        hiddenInputs: root?.querySelectorAll('[data-wumen-player-hidden]').length ?? 0,
        affectedNative:
          root?.querySelectorAll(
            'video[data-wumen-hidden],[data-e2e=video-desc][data-wumen-hidden],[data-e2e=video-player-digg][data-wumen-hidden]',
          ).length ?? 0,
        markerCount: document.querySelectorAll('[data-wumen-hidden],[data-wumen-player-hidden]')
          .length,
        clicks: { ...probe.clicks },
      };
    };
    const surfaceSig = () => {
      const root = document.querySelector(active);
      const video = root?.querySelector('video') ?? document.querySelector('video') ?? null;
      const src = video ? video.currentSrc || video.src || '' : '';
      return {
        root: id(root),
        video: id(video),
        src: digest(src) || null,
        clear: id(document.querySelector(clear)),
        dan: id(document.querySelector(dan)),
      };
    };
    probe.remember = () => {
      probe.lastSig = surfaceSig();
      return probe.lastSig.root !== null;
    };
    probe.changed = () => {
      const current = surfaceSig();
      return (
        current.root !== probe.lastSig?.root ||
        current.video !== probe.lastSig?.video ||
        current.src !== probe.lastSig?.src ||
        current.clear !== probe.lastSig?.clear ||
        current.dan !== probe.lastSig?.dan
      );
    };
    window.__wumenProbe = probe;
    const record = (kind) => (event) => {
      probe.clicks[kind] += 1;
      probe.clicks.trusted += event.isTrusted ? 1 : 0;
    };
    document.addEventListener(
      'click',
      (event) => {
        if (event.target?.closest?.(clear)) record('clear')(event);
        else if (event.target?.closest?.(dan)) record('danmaku')(event);
      },
      true,
    );
  });
}

async function waitFor(fn, timeout, label, recordFailure = true) {
  try {
    await page.waitForFunction(fn, undefined, { timeout });
    return true;
  } catch {
    if (recordFailure) fail(stage, label + '-timeout');
    return false;
  }
}

async function closeLoginIfPresent() {
  const login = page.locator('[id^="login-full-panel-"]');
  if (!(await login.count())) return true;
  stage = 'native dismiss';
  const close = login.locator('svg').first();
  const box = await close.boundingBox();
  if (
    !box ||
    Math.abs(box.x - 1024) > 3 ||
    Math.abs(box.y - 230) > 3 ||
    Math.abs(box.width - 37) > 3
  ) {
    fail(stage, 'unknown-login-layout');
    return false;
  }
  await close.click({ timeout: 5000 });
  await login.waitFor({ state: 'hidden', timeout: 8000 });
  return true;
}

async function settleAndSample(label, predicate, note) {
  await page.waitForTimeout(2200);
  const row = await snapshot(label);
  if (!predicate(row)) fail(label, note ?? 'unexpected-state');
  return row;
}

async function switchBy(key, label) {
  stage = label;
  await page.evaluate(() => window.__wumenProbe?.remember());
  await page.keyboard.press(key);
  const changed = await waitFor(
    () => window.__wumenProbe?.changed() === true,
    15000,
    label + '-active-change',
  );
  if (!changed) return null;
  return settleAndSample(label, enhanced, 'not-enhanced');
}

async function main() {
  worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent('serviceworker', { timeout: 15000 }));
  page = await context.newPage();
  stage = 'navigation';
  const response = await page.goto('https://www.douyin.com/jingxuan?modal_id=7715442131309693178', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  out.http = response?.status();
  stage = 'player mount';
  await page.waitForSelector(CLEAR, { timeout: 55000 });
  await page.waitForTimeout(4500);
  if (!(await closeLoginIfPresent())) return;
  await page.waitForTimeout(1200);
  const guide = page.locator('[data-e2e="recommend-guide-mask"]');
  if (await guide.count()) {
    stage = 'onboarding';
    const ack = guide.getByText(/我知道了|知道了|下一步|我已知晓/).first();
    await ((await ack.count()) ? ack : guide).click({ timeout: 4000 }).catch(() => {});
  }
  await page.waitForSelector(DAN, { timeout: 28000 });
  await page
    .locator(DAN)
    .hover({ timeout: 6000 })
    .catch(() => {});
  await page.waitForTimeout(2400);
  await installProbe();
  const baseline = await settleAndSample('baseline', enhanced, 'defaults-not-applied');

  for (let index = 1; index <= switches; index += 1) {
    await switchBy('ArrowDown', 'down-' + index);
  }
  for (let index = 1; index <= switches; index += 1) {
    await switchBy('ArrowUp', 'up-' + index);
  }

  stage = 'wheel';
  await page.evaluate(() => window.__wumenProbe?.remember());
  await page.mouse.move(720, 450);
  await page.mouse.wheel(0, 700);
  if (
    await waitFor(
      () => window.__wumenProbe?.changed() === true,
      15000,
      'wheel-active-change',
      false,
    )
  )
    await settleAndSample('wheel', enhanced, 'not-enhanced');
  else out.wheel = 'NOT_OBSERVED';

  stage = 'keyboard';
  await page.evaluate(() => window.__wumenProbe?.remember());
  await page.keyboard.press('PageDown');
  if (
    await waitFor(
      () => window.__wumenProbe?.changed() === true,
      15000,
      'keyboard-active-change',
      false,
    )
  )
    await settleAndSample('keyboard', enhanced, 'not-enhanced');
  else out.pageDown = 'NOT_OBSERVED';

  stage = 'rapid';
  await page.evaluate(() => window.__wumenProbe?.remember());
  for (let index = 0; index < 3; index += 1) {
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(180);
  }
  await page.waitForTimeout(3200);
  const rapid = await snapshot('rapid');
  if (!enhanced(rapid) && rapid.diag?.player?.immersive !== 'user')
    fail('rapid', 'not-enhanced-after-rapid-switch');

  stage = 'user choices';
  out.danmakuUser = 'BLOCKED';
  try {
    await page.locator(DAN).click({ timeout: 4000 });
  } catch {
    // The logged-out control can sit behind the native input overlay.
  }
  await page.locator(CLEAR).click({ timeout: 5000 });
  await page.waitForTimeout(2200);
  const user = await snapshot('user');
  const immersiveUser = user.diag?.player?.immersive === 'user';
  if (user.diag?.player?.danmaku === 'user' && user.danState === true) out.danmakuUser = 'OBSERVED';
  const danmakuUser = out.danmakuUser === 'OBSERVED';
  if (!immersiveUser) {
    out.clearUser = 'BLOCKED';
    block('clear-user-choice');
  }
  if (!danmakuUser) block('danmaku-user-choice');
  if (immersiveUser) {
    if (!userKept(user)) fail('user', 'user-choice-not-kept');
    for (let index = 1; index <= 3; index += 1) {
      await page.evaluate(() => window.__wumenProbe?.remember());
      await page.keyboard.press('ArrowDown');
      if (await waitFor(() => window.__wumenProbe?.changed() === true, 15000, 'user-switch-change'))
        await settleAndSample('user-next-' + index, userKept, 'user-choice-not-kept');
    }
  } else {
    out.userNext = 'BLOCKED';
    block('user-next');
  }

  stage = 'gate deny';
  const loginEntry = page
    .locator('header button, header a')
    .filter({ hasText: /^登录$/ })
    .first();
  if (await loginEntry.count()) {
    await loginEntry.click({ timeout: 5000 }).catch(() => {});
    const denied = await page
      .waitForFunction(
        () => {
          const login = document.querySelector('[id^="login-full-panel-"]');
          return !!login;
        },
        undefined,
        { timeout: 9000 },
      )
      .then(() => true)
      .catch(() => false);
    await page.waitForTimeout(1800);
    const gate = await snapshot('gate-deny');
    if (denied) {
      out.gateTransition = 'OBSERVED';
      if (!restored(gate)) fail('gate-deny', 'native-not-restored');
      if (await closeLoginIfPresent()) {
        const allowed = await page
          .waitForFunction(
            () => {
              const root = document.querySelector('[data-e2e="feed-active-video"]');
              const clear = root?.querySelector(
                'xg-icon.xgplayer-immersive-switch-setting button.xg-switch',
              );
              return (
                clear?.classList.contains('xg-switch-checked') === true &&
                root?.classList.contains('immersive-player-switch-on') === true
              );
            },
            undefined,
            { timeout: 12000 },
          )
          .then(() => true)
          .catch(() => false);
        await page.waitForTimeout(1200);
        const resumed = await snapshot('gate-allow');
        if (!allowed || resumed.diag?.gateAllowed !== true) fail('gate-allow', 'not-reapplied');
        else if (!enhanced(resumed) && !userKept(resumed)) fail('gate-allow', 'unexpected-state');
      }
    } else {
      out.gateTransition = 'BLOCKED';
      block('gate-transition');
    }
  } else {
    out.gateLoginEntry = 'NOT_OBSERVED';
    out.gateTransition = 'BLOCKED';
    block('gate-transition');
  }

  stage = 'pause';
  await worker.evaluate(async () => {
    const key = 'wumen.settings.v2';
    const state = (await globalThis.chrome.storage.local.get(key))[key] ?? {
      schemaVersion: 2,
      sites: {},
    };
    state.sites.douyin = { ...state.sites.douyin, enabled: false };
    await globalThis.chrome.storage.local.set({ [key]: state });
  });
  await page.waitForTimeout(2000);
  const paused = await snapshot('pause');
  if (paused.diag?.running !== false) fail('pause', 'runtime-running');
  if (immersiveUser && danmakuUser) {
    const userState = [...out.samples]
      .reverse()
      .find((sample) => /^(user|user-next-\d+)$/.test(sample.label));
    if (
      paused.clearButton !== userState?.clearButton ||
      paused.clearPlayer !== userState?.clearPlayer ||
      paused.danState !== userState?.danState
    )
      fail('pause', 'native-not-restored');
  } else {
    out.pauseCompare = 'BLOCKED';
    block('pause-user-compare');
  }
  await worker.evaluate(async () => {
    const key = 'wumen.settings.v2';
    const state = (await globalThis.chrome.storage.local.get(key))[key] ?? {
      schemaVersion: 2,
      sites: {},
    };
    state.sites.douyin = { ...state.sites.douyin, enabled: true };
    await globalThis.chrome.storage.local.set({ [key]: state });
  });
  await page.waitForTimeout(2600);
  const resumed = await snapshot('pause-resume');
  if (!enhanced(resumed) && !userKept(resumed)) fail('pause-resume', 'not-reapplied');

  out.result = out.failures.length ? 'FAIL' : (out.blocked ?? []).length ? 'PASS_PARTIAL' : 'PASS';
  out.baseline = {
    clearId: baseline?.clearId,
    rootId: baseline?.rootId,
    videoId: baseline?.videoId,
  };
  out.identityReuse = {
    rootsDistinct:
      new Set(out.samples.map((row) => row.rootId).filter((id) => id !== null)).size > 1,
    videosDistinct:
      new Set(out.samples.map((row) => row.videoId).filter((id) => id !== null)).size > 1,
    controlsDistinct:
      new Set(out.samples.flatMap((row) => [row.clearId, row.danId]).filter((id) => id !== null))
        .size > 2,
    videoKeys: [...new Set(out.samples.map((row) => row.videoKey).filter(Boolean))].length,
  };
  out.hash = hash;
}

try {
  await main();
} catch (error) {
  out.stoppedAt = stage;
  out.error = error?.name ?? 'error';
} finally {
  await context.close().catch(() => {});
  persist();
  console.info(out.result, out.stoppedAt ?? '', out.failures.slice(0, 6));
  if (out.result === 'FAIL') process.exitCode = 1;
}
