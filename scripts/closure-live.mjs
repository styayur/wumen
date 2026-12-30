// Sequential, isolated anonymous checks. No request interception, login input,
// scripted media state, fixture injection or export of browsing identifiers.
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { buildEvidence } from './build-evidence.mjs';
import {
  routes,
  states,
  nativeSnapshot,
  diagnostics,
  findings,
  stopReason,
  publicPage,
} from './closure-observations.mjs';

const { values } = parseArgs({
  options: {
    extension: { type: 'string' },
    only: { type: 'string' },
    states: { type: 'string' },
    routes: { type: 'string' },
    switches: { type: 'string', default: '10' },
    out: { type: 'string', default: '.cache/r23' },
  },
});
if (!values.extension) throw Error('Specify --extension=PATH to an unpacked Chromium build');
function subset(value, choices) {
  const items = value?.split(',') ?? choices;
  if (new Set(items).size !== items.length || items.some((x) => !choices.includes(x)))
    throw Error('Invalid filter');
  return items;
}
const sites = subset(values.only, Object.keys(routes));
const modes = subset(values.states, states);
const included = subset(values.routes, [
  ...new Set(sites.flatMap((site) => Object.keys(routes[site]))),
]);
const switches = Number(values.switches);
if (!Number.isInteger(switches) || switches < 1 || switches > 10)
  throw Error('Expected 1–10 switches');
const extension = path.resolve(values.extension);
const build = buildEvidence(extension);
const base = path.resolve(values.out);
mkdirSync(base, { recursive: true });
const dir = mkdtempSync(path.join(base, 'comparison-'));
const temp = path.join(dir, 'tmp');
mkdirSync(temp);
process.env.TEMP = process.env.TMP = process.env.TMPDIR = temp;
const hash = createHash('sha256');
for (const file of [
  './closure-live.mjs',
  './closure-observations.mjs',
  './build-evidence.mjs',
  './public-targets.mjs',
])
  hash.update(readFileSync(new URL(file, import.meta.url)));
const report = {
  build,
  startedAt: new Date().toISOString(),
  scriptSha256: hash.digest('hex'),
  sites,
  modes,
  included,
  switches,
  runs: [],
};
console.info('Evidence directory', dir);
const save = () =>
  writeFileSync(path.join(dir, 'observations.json'), JSON.stringify(report, null, 2) + '\n');
const mediaSelector = {
  douyin:
    '[data-e2e="player-container"] video,[data-e2e="feed-active-video"] video,.modalPlayer.xgplayer video',
  bilibili: '#bilibili-player video,.bpx-player-container video',
};
const loginSelector = {
  douyin: 'header button',
  bilibili: '.header-avatar-unlogin-wrap',
  zhihu:
    'header button.Button,header button.AppHeader-login,header button.SignFlowHomepage-loginButton',
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const failure = (e) =>
  e.name === 'TimeoutError' ? 'timeout' : /net::/.test(e.message) ? 'network' : 'probe-error';
const observedLinks = new Map();
async function runtime(page, site, mode) {
  if (mode === 'off') return null;
  const ctx = page.context();
  const sw = ctx.serviceWorkers().find((w) => w.url().startsWith('chrome-extension://'));
  if (!sw) return null;
  const d = await sw
    .evaluate(
      async ({ site, origin }) => {
        const api = globalThis.chrome;
        const [tab] = await api.tabs.query({ active: true, currentWindow: true });
        if (!tab?.url || new URL(tab.url).origin !== origin) return null;
        const state = (await api.tabs.sendMessage(tab.id, { type: 'wumen:get-diagnostics' }))
          ?.diagnostics;
        if (!state || state.siteId !== site) return null;
        return {
          running: state.running,
          status: state.status,
          errors: { length: state.errors?.length },
          gate: state.gate && {
            gateType: state.gate.gateType,
            userInitiated: state.gate.userInitiated,
            recoveryAttempts: state.gate.recoveryAttempts,
          },
          availability: state.availability,
          resourceCounters: state.resourceCounters,
          corePerformance: {
            pageType: state.corePerformance?.pageType,
            generation: state.corePerformance?.generation,
          },
        };
      },
      { site, origin: new URL(page.url()).origin },
    )
    .catch(() => null);
  return diagnostics(d);
}

async function snapshot(scope, stage, http) {
  const { page, site, mode, kind, row } = scope;
  const entry = { stage, http };
  if (publicPage(site, kind, page.url()) && (!http || http < 400)) {
    entry.native = await page.evaluate(nativeSnapshot);
    entry.runtime = await runtime(page, site, mode);
  }
  entry.stop = stopReason(entry, mode);
  entry.findings = findings(entry);
  row.samples.push(entry);
  save();
  return entry;
}
async function safe({ page, site, kind, mode }) {
  if (!publicPage(site, kind, page.url())) return false;
  const native = await page.evaluate(nativeSnapshot);
  return !stopReason({ native, runtime: await runtime(page, site, mode) }, mode);
}

async function discover(scope) {
  if (scope.site !== 'douyin' || !(await safe(scope))) return;
  const links = await scope.page.evaluate(() => {
    const list = [...document.links].filter(
      (a) =>
        a.origin === location.origin &&
        a.getClientRects().length &&
        !a.closest('form,[role=dialog],[data-wumen-hidden],[data-e2e=feed-ad]'),
    );
    return {
      profile: (
        list.find(
          (a) => a.closest('[data-e2e="user-info"]') && /^\/user\/[\w-]+$/.test(a.pathname),
        ) ?? list.find((a) => /^\/user\/[\w-]+$/.test(a.pathname))
      )?.pathname,
      note: list.find((a) => /^\/note\/\d+$/.test(a.pathname))?.pathname,
    };
  });
  for (const [kind, pathname] of Object.entries(links)) {
    if (!pathname || observedLinks.has(kind)) continue;
    const url = 'https://www.douyin.com' + pathname;
    if (publicPage('douyin', kind, url)) observedLinks.set(kind, url);
  }
}
async function scroll(scope, stage, amount = 850) {
  if (!(await safe(scope))) return;
  const { page } = scope;
  const before = await page.evaluate(() => scrollY);
  await page.mouse.move(500, 650);
  await page.mouse.wheel(0, amount);
  await wait(1800);
  const after = await snapshot(scope, stage);
  if (after.native) after.moved = (await page.evaluate(() => scrollY)) !== before;
  return after;
}

async function search(scope) {
  const { site, page, row } = scope;
  const after = await scroll(scope, 'search-scroll', 500);
  if (!after || after.stop) return;
  const pattern =
    site === 'douyin'
      ? 'a[href*="/video/"],a[href*="/note/"]'
      : '.bili-video-card a[href*="/video/BV"]';
  const anchor = await page.evaluateHandle((pattern) => {
    const list = [...document.querySelectorAll(pattern)].slice(0, 180);
    return list.find((a) => {
      const rect = a.getBoundingClientRect();
      if (
        !rect.width ||
        !rect.height ||
        rect.top < 85 ||
        rect.bottom > innerHeight ||
        a.closest('form,[data-wumen-hidden],[data-e2e=feed-ad],[data-promoted]')
      )
        return false;
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return a.contains(hit) && !hit.closest('button,input,form');
    });
  }, pattern);
  const link = anchor.asElement();
  row.search = {};
  if (
    !link ||
    !publicPage(site, 'detail', await link.evaluate((a) => a.href)) ||
    !(await safe(scope))
  ) {
    row.search.reason = 'no-safe-link';
    return;
  }
  const start = page.url();
  // A scrolling document may contain an overflow container whose own
  // scrollTop is zero. Compare the same scroll surface in both samples.
  const capture = (source) =>
    page.evaluate(
      ({ pattern, source }) => {
        if (source === 'window' || (!source && scrollY > 0))
          return { source: 'window', top: scrollY };
        const link = document.querySelector(pattern);
        let depth = 0;
        for (let el = link?.parentElement; el; el = el.parentElement) {
          if (
            el.scrollHeight > el.clientHeight &&
            /^(scroll|auto)$/.test(getComputedStyle(el).overflowY)
          ) {
            depth++;
            if (source === depth || (!source && el.scrollTop > 0))
              return { source: depth, top: el.scrollTop };
          }
        }
        return null;
      },
      { pattern, source },
    );
  const position = await capture();
  if (position) row.search.positionSource = position.source === 'window' ? 'window' : 'container';
  const before = page.context().pages();
  await link.click({ timeout: 2300 });
  await wait(4000);
  const popup = page
    .context()
    .pages()
    .find((p) => !before.includes(p));
  const dest = popup ?? page;
  row.search.via = popup ? 'tab' : 'history';
  try {
    const detail = await snapshot({ ...scope, page: dest, kind: 'detail' }, 'search-detail');
    row.search.detailRendered =
      !!detail.native && (detail.native.visibleVideos > 0 || detail.native.noteImages > 0);
    if (!popup) {
      if (detail.stop || page.url() === start) return;
      await page.goBack({ waitUntil: 'domcontentloaded', timeout: 10000 });
    }
  } finally {
    if (popup) await popup.close().catch(() => {});
  }
  await page.bringToFront();
  await wait(1800);
  const back = await snapshot(scope, 'search-return');
  row.search.samePage = page.url() === start;
  // A result may append analytics parameters to its opener. Preserve exact
  // URL equality separately and verify that the original link remains mounted.
  row.search.sameDocument =
    !!popup && !back.stop && (await link.evaluate((a) => a.isConnected).catch(() => false));
  if (!back.stop && (row.search.samePage || row.search.sameDocument) && position?.top > 0) {
    const restored = await capture(position.source);
    if (restored) row.search.positionWithin24px = Math.abs(restored.top - position.top) <= 24;
  }
}

async function login(scope) {
  const { site, page, row } = scope;
  if (!(await safe(scope))) return;
  const header = page.locator(loginSelector[site]);
  const entry =
    site === 'bilibili'
      ? header.getByText('登录', { exact: true }).filter({ visible: true })
      : header.filter({ visible: true, hasText: /^\s*登录\s*$/ });
  row.login = { entries: await entry.count() };
  if (
    row.login.entries !== 1 ||
    !(await entry.evaluate(
      (el) => !el.closest('a,form,[role=dialog]') && !el.querySelector('a,form,input'),
    ))
  )
    return;
  await entry.click({ timeout: 2300 });
  row.login.clicked = true;
  await wait(2300);
  const opened = await snapshot(scope, 'login-open');
  if (!opened.native?.auth) return;
  const fields = page.locator(
    'input[type=password]:visible,input[type=tel]:visible,input[autocomplete=one-time-code]:visible',
  );
  row.login.fields = await fields.count();
  await wait(16000);
  const later = await snapshot(scope, 'login-held');
  row.login.stillPresent = later.native?.auth === true;
  if (later.native) row.login.fieldsAfterWait = await fields.count();
}

async function unique(scope) {
  const { page, site } = scope;
  const handle = await page.evaluateHandle((selector) => {
    const eligible = [...document.querySelectorAll(selector)].filter((v) => {
      const r = v.getBoundingClientRect();
      return (
        r.width > 150 &&
        r.height > 90 &&
        r.left < innerWidth &&
        r.right > 0 &&
        r.top < innerHeight &&
        r.bottom > 0 &&
        getComputedStyle(v).visibility === 'visible' &&
        v.readyState >= 2 &&
        !v.ended &&
        !v.error &&
        !v.closest(
          '.ad-showing,.bpx-player-ad,[aria-hidden=true],[data-wumen-hidden],[data-e2e=feed-live]',
        )
      );
    });
    return eligible.length === 1 ? eligible[0] : null;
  }, mediaSelector[site]);
  return handle.asElement();
}
const media = (v) =>
  v.evaluate((el) => ({
    playing: el.isConnected && !el.paused && !el.ended,
    paused: el.isConnected && el.paused && !el.ended,
    time: el.currentTime,
    volume: el.volume,
    muted: el.muted,
    rate: el.playbackRate,
  }));
const preferences = (a, b) =>
  Object.fromEntries(['volume', 'muted', 'rate'].map((key) => [key, a[key] === b[key]]));
const focus = (v) =>
  v.evaluate(
    (el) =>
      el.isConnected &&
      !!document.activeElement?.contains(el) &&
      !document.activeElement?.closest(
        'form,input,textarea,a,button,[role=button],[contenteditable]',
      ),
  );
async function player(scope) {
  const { page, row, site } = scope;
  const v = await unique(scope);
  const m = (row.media = { unique: !!v });
  if (!v) return;
  const before = await media(v);
  await wait(600);
  const playing = await media(v);
  m.progress = playing.playing && playing.time > before.time;
  if (!m.progress || !(await safe(scope)) || !(await focus(v))) return;
  await page.keyboard.press('Space');
  await wait(600);
  const pause = await media(v);
  m.paused = pause.paused;
  if (!m.paused) return;
  await wait(1200);
  const held = await media(v);
  m.pauseHeld = held.paused && held.time === pause.time;
  if (!m.pauseHeld || !(await safe(scope)) || !(await focus(v))) return;
  await page.keyboard.press('Space');
  await wait(850);
  const resumed = await media(v);
  m.resumed = resumed.playing && resumed.time > held.time;
  m.keptAfterResume = preferences(before, resumed);
  if (!m.resumed || !(await safe(scope))) return;
  await v.hover({ timeout: 1400 }).catch(() => {});
  if (site === 'bilibili') {
    const rate = page.locator('.bpx-player-ctrl-playbackrate:visible');
    const item = page.locator('.bpx-player-ctrl-playbackrate-menu-item[data-value="1.25"]:visible');
    if ((await rate.count()) === 1) {
      await rate.hover({ timeout: 1600 }).catch(() => {});
      await wait(350);
      if ((await item.count()) === 1 && (await safe(scope))) {
        await item.click({ timeout: 1600 });
        await wait(700);
        m.choseRate = (await media(v)).rate === 1.25;
      }
    }
  }
  if (!(await safe(scope))) return;
  const picked = await media(v);
  const full = page.locator(
    site === 'bilibili' ? '.bpx-player-ctrl-full:visible' : '.xgplayer-fullscreen:visible',
  );
  if ((await full.count()) !== 1) return;
  await full.click({ timeout: 1800 });
  await wait(650);
  m.fullscreen = await v.evaluate((el) => !!document.fullscreenElement?.contains(el));
  if (!m.fullscreen || !(await safe(scope))) return;
  await page.keyboard.press('Escape');
  await wait(550);
  m.escapeExit = await page.evaluate(() => !document.fullscreenElement);
  if (!m.escapeExit && (await safe(scope))) {
    await v.hover({ timeout: 1400 }).catch(() => {});
    if (
      (await full.count()) === 1 &&
      (await full.evaluate((el) => document.fullscreenElement?.contains(el)))
    ) {
      await full.click({ timeout: 1800 });
      await wait(550);
    }
  }
  m.exit = await page.evaluate(() => !document.fullscreenElement);
  m.keptAfterFullscreen = preferences(picked, await media(v));
}

async function switchVideos(scope) {
  const { site, page, row, kind } = scope;
  row.switches = [];
  for (let i = 0; i < (site === 'douyin' ? switches : 1); i++) {
    const video = await unique(scope);
    if (!video || !(await safe(scope))) return;
    const next = page.locator(
      site === 'bilibili'
        ? '.bpx-player-ctrl-next:visible'
        : '[data-e2e=video-switch-next-arrow]:visible',
    );
    const saved = await video.evaluateHandle((el) => ({ el, src: el.currentSrc }));
    if (site === 'douyin' && kind === 'curated' && (await focus(video)))
      await page.keyboard.press('ArrowDown');
    else if (
      (await next.count()) === 1 &&
      !(await next.evaluate((el) => !!el.closest('a,form,[disabled],[aria-disabled=true]')))
    )
      await next.click({ timeout: 1800 });
    else return;
    await wait(3000);
    const after = await snapshot(scope, 'next');
    const outcome = {};
    row.switches.push(outcome);
    if (!after.native) return;
    const active = await unique(scope);
    if (!active) return;
    const transition = await active
      .evaluate(
        (el, old) => ({
          replaced: el !== old.el,
          detached: !old.el.isConnected,
          sourceChanged: !!el.currentSrc && !!old.src && el.currentSrc !== old.src,
        }),
        saved,
      )
      .catch(() => null);
    if (!transition) return;
    Object.assign(outcome, transition);
    const current = await media(active);
    await wait(650);
    const later = await media(active);
    outcome.progress = later.playing && later.time > current.time;
    await saved.dispose();
    if (after.stop || !outcome.sourceChanged || !outcome.progress) return;
  }
}

async function runPage(ctx, site, mode, kind, run) {
  const row = { kind, startedAt: new Date().toISOString(), samples: [] };
  run.rows.push(row);
  const url = routes[site][kind] ?? observedLinks.get(kind);
  if (!url) {
    row.reason = 'no-public-link';
    save();
    return;
  }
  const page = await ctx.newPage();
  page.setDefaultTimeout(4000);
  const scope = { page, site, mode, kind, row };
  const deadline = setTimeout(() => {
    row.reason = 'deadline';
    void page.close().catch(() => {});
  }, 95000);
  try {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 22000 });
    if (!response) {
      row.reason = 'no-response';
      return;
    }
    if (response.ok()) await wait(kind === 'video' && site === 'douyin' ? 5000 : 5300);
    const start = await snapshot(scope, 'load', response.status());
    if (kind === 'search' && site === 'douyin' && start.stop === 'challenge') {
      await wait(2800);
      await snapshot(scope, 'challenge-settled');
    }
    if (start.stop) {
      row.reason = start.stop;
      return;
    }
    await discover(scope);
    if (kind === 'search') await search(scope);
    else if (kind === 'home') await login(scope);
    else if (kind === 'profile') {
      for (let i = 0; i < 3; i++) {
        const more = await scroll(scope, 'works-scroll', 1150);
        if (!more || more.stop) break;
        await discover(scope);
      }
    } else if (kind === 'video' || kind === 'modal' || kind === 'curated') {
      if (kind === 'video' || kind === 'modal')
        await player(scope).catch((e) => {
          row.mediaError = failure(e);
        });
      if (kind === 'video') {
        const comments = await scroll(scope, 'comments', 950);
        if (!comments || comments.stop) return;
        if (site === 'bilibili' && !comments.native.shadowThreads) {
          await wait(2400);
          const delayed = await snapshot(scope, 'comments-settled');
          if (delayed.stop) return;
        }
        await scroll(scope, 'video-return', -950);
      }
      await switchVideos(scope);
      if (site === 'douyin' && kind === 'curated') await login(scope);
    } else {
      const scrolled = await scroll(scope, 'read');
      if (scrolled && !scrolled.stop) await scroll(scope, 'read-return', -850);
    }
    await snapshot(scope, 'end');
  } catch (e) {
    row.reason ??= failure(e);
  } finally {
    clearTimeout(deadline);
    await page.close().catch(() => {});
    row.finishedAt = new Date().toISOString();
    save();
    console.info(
      site,
      mode,
      kind,
      row.reason ?? row.samples.at(-1)?.stop ?? 'sampled',
      row.samples.length,
    );
  }
}

async function runSite(site, mode) {
  const run = { site, mode, rows: [] };
  report.runs.push(run);
  const args =
    mode === 'off'
      ? ['--disable-extensions']
      : ['--disable-extensions-except=' + extension, '--load-extension=' + extension];
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    locale: 'zh-CN',
    headless: true,
    viewport: { width: 1440, height: 900 },
    args: ['--mute-audio', ...args],
  });
  try {
    run.browser = ctx.browser().version();
    if (mode !== 'off') {
      const sw =
        ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker', { timeout: 12000 }));
      run.configured = await sw.evaluate(
        async ({ site, mode }) => {
          const api = globalThis.chrome;
          const key = 'wumen.settings.v2';
          if (mode === 'continuity')
            await api.storage.local.set({
              [key]: {
                schemaVersion: 2,
                sites: { [site]: { enabled: true, features: { continuity: true } } },
              },
            });
          const saved = (await api.storage.local.get(key))[key]?.sites?.[site];
          return (
            saved?.enabled !== false &&
            (saved?.features?.continuity === true) === (mode === 'continuity')
          );
        },
        { site, mode },
      );
      if (!run.configured) throw Error('settings');
    }
    for (const kind of Object.keys(routes[site]))
      if (included.includes(kind)) await runPage(ctx, site, mode, kind, run);
  } finally {
    await ctx.close();
    save();
  }
}
for (const site of sites)
  for (const mode of modes) {
    try {
      await runSite(site, mode);
    } catch (e) {
      report.runs.at(-1).error = failure(e);
      process.exitCode = 1;
      save();
    }
  }
report.finishedAt = new Date().toISOString();
report.endBuild = buildEvidence(extension);
save();
if (report.endBuild.buildSha256 !== build.buildSha256) throw Error('Build changed during run');
