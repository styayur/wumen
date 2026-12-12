// Paired, offline Chromium trace of unpacked production ZIPs. With no --candidate,
// run a short baseline-only harness check that cannot produce an acceptance result.
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { availableParallelism, cpus } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: { baseline: { type: 'string' }, candidate: { type: 'string' }, out: { type: 'string' } },
});
if (!values.baseline || !values.out) {
  throw new Error(
    'Usage: node scripts/performance-matrix.mjs --baseline=DIR --candidate=DIR --out=FILE',
  );
}
const checkOnly = !values.candidate;
const config = {
  appendBatches: checkOnly ? 2 : 6,
  batches: checkOnly ? 2 : 12,
  rows: 12,
  cadenceMs: 400,
  cyclesPerSite: checkOnly ? 1 : 9,
};
let browserVersion;
const sites = {
  bilibili: 'https://www.bilibili.com/',
  douyin: 'https://www.douyin.com/jingxuan?modal_id=100',
  rednote: 'https://www.rednote.com/zh',
  zhihu: 'https://www.zhihu.com/question/100',
  weibo: 'https://weibo.com/',
  xiaohongshu: 'https://www.xiaohongshu.com/explore',
};

async function build(directory) {
  const dir = await realpath(directory);
  const manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8'));
  const scripts = manifest.content_scripts.flatMap((entry) => entry.js ?? []);
  if (
    dir.includes(',') ||
    manifest.manifest_version !== 3 ||
    !scripts.length ||
    !manifest.background?.service_worker ||
    manifest.content_scripts.some((entry) => entry.all_frames)
  ) {
    throw new Error(
      'Expected an unpacked MV3 extension with top-frame content scripts and a worker',
    );
  }
  const hash = createHash('sha256');
  async function visit(prefix) {
    const entries = await readdir(path.join(dir, prefix), { withFileTypes: true });
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const name = prefix + entry.name;
      if (entry.isDirectory()) await visit(name + '/');
      else if (entry.isFile()) {
        const bytes = await readFile(path.join(dir, name));
        if (name.endsWith('.js') && bytes.includes('wumen:e2e-simulate-permission-removal')) {
          throw new Error('Refusing a build with the E2E permissions bridge');
        }
        hash
          .update(JSON.stringify([name, bytes.length]))
          .update('\n')
          .update(bytes);
      } else throw new Error('Unexpected non-file in unpacked tree');
    }
  }
  await visit('');
  return {
    dir,
    scripts,
    worker: manifest.background.service_worker,
    identity: {
      version: manifest.version,
      versionName: manifest.version_name ?? null,
      treeSha256: hash.digest('hex'),
    },
  };
}

// This is injected only into the extension's isolated realm on an offline test page.
// Count callback deliveries and takeRecords separately. Never hold removed nodes strongly.
function installCounters() {
  let metrics;
  let nodes;
  let observed = 0;
  const active = new WeakSet();
  const snapshot = () => {
    const result = { ...metrics, activeObservers: observed };
    nodes = new WeakSet();
    metrics = {
      observerCallbacks: 0,
      callbackRecords: 0,
      drainedRecords: 0,
      nodeReferences: 0,
      uniqueNodes: 0,
      documentQueries: 0,
      subtreeQueries: 0,
    };
    return result;
  };
  snapshot();
  Object.defineProperty(globalThis, '__wumenMatrixRead', { value: snapshot });
  function signal(node) {
    metrics.nodeReferences++;
    if (!nodes.has(node)) {
      nodes.add(node);
      metrics.uniqueNodes++;
    }
  }
  function count(records) {
    for (const record of records) {
      signal(record.target);
      for (const node of record.addedNodes) signal(node);
      for (const node of record.removedNodes) signal(node);
    }
  }
  const Native = globalThis.MutationObserver;
  const { observe, disconnect, takeRecords } = Native.prototype;
  Native.prototype.observe = function (...args) {
    Reflect.apply(observe, this, args);
    if (!active.has(this)) {
      active.add(this);
      observed++;
    }
  };
  Native.prototype.disconnect = function () {
    Reflect.apply(disconnect, this, []);
    if (active.delete(this)) observed--;
  };
  Native.prototype.takeRecords = function () {
    const records = Reflect.apply(takeRecords, this, []);
    metrics.drainedRecords += records.length;
    count(records);
    return records;
  };
  globalThis.MutationObserver = new Proxy(Native, {
    construct(target, [callback], newTarget) {
      return Reflect.construct(
        target,
        [
          function (records, observer) {
            metrics.observerCallbacks++;
            metrics.callbackRecords += records.length;
            count(records);
            return Reflect.apply(callback, this, [records, observer]);
          },
        ],
        newTarget,
      );
    },
  });
  for (const prototype of [Document.prototype, Element.prototype]) {
    for (const key of ['querySelector', 'querySelectorAll']) {
      const original = prototype[key];
      prototype[key] = function (...args) {
        if (this === document || this === document.body || this === document.documentElement)
          metrics.documentQueries++;
        else metrics.subtreeQueries++;
        return Reflect.apply(original, this, args);
      };
    }
  }
}

async function navigate(page, cdp, scripts, worker, url) {
  const targets = new Set(scripts.map((file) => new URL(file, worker.url()).href));
  const parsed = new Map();
  let realm;
  let error;
  cdp.on('Debugger.scriptParsed', (event) => {
    if (targets.has(event.url)) parsed.set(event.scriptId, event.executionContextId);
  });
  cdp.on('Debugger.paused', async ({ callFrames: [frame] }) => {
    try {
      const id = parsed.get(frame.location.scriptId);
      if (!id || id === realm) return;
      if (realm) throw new Error('Content scripts used more than one realm');
      const result = await cdp.send('Debugger.evaluateOnCallFrame', {
        callFrameId: frame.callFrameId,
        expression: '(' + installCounters.toString() + ')()',
      });
      if (result.exceptionDetails) throw new Error('Failed to instrument content script');
      realm = id;
    } catch (e) {
      error = e;
    } finally {
      await cdp.send('Debugger.resume').catch(() => {});
    }
  });
  await cdp.send('Runtime.enable');
  await cdp.send('Debugger.enable');
  for (const target of targets)
    await cdp.send('Debugger.setBreakpointByUrl', { url: target, lineNumber: 0 });
  await page.goto(url, { waitUntil: 'load' });
  await cdp.send('Debugger.disable');
  if (error) throw error;
  if (!realm) throw new Error('Missing isolated content script realm');
  return async () => {
    const { result } = await cdp.send('Runtime.evaluate', {
      contextId: realm,
      expression: 'globalThis.__wumenMatrixRead()',
      returnByValue: true,
    });
    if (!result.value) throw new Error('Counter read failed');
    const v = result.value;
    return {
      ...v,
      mutationRecords: v.callbackRecords + v.drainedRecords,
      duplicateReferenceRatio: v.nodeReferences ? 1 - v.uniqueNodes / v.nodeReferences : null,
      selectorQueries: v.documentQueries + v.subtreeQueries,
    };
  };
}

// The site model runs in the page realm. Its assertions cannot add isolated-world queries.
function installFixture({ site, rows }) {
  const text = '这是普通内容，用于验证网站正文图片播放器和用户互动不会被扩展隐藏。'.repeat(3);
  const [feed, content, promotion] = {
    bilibili: ['recommended-container', 'bili-video-card', 'class="ad-report"'],
    douyin: ['discover-video-card-item', 'video-info-detail', 'data-e2e="feed-ad"'],
    zhihu: ['Question-main', 'RichText', 'data-ad="true"'],
    weibo: ['Feed', 'WB_text', 'feedtype="ad"'],
    rednote: ['feeds-page', 'note-item', 'class="sponsored"'],
    xiaohongshu: ['feeds-page', 'note-item', 'class="sponsored"'],
  }[site];
  const longTasks = [];
  const observer = PerformanceObserver.supportedEntryTypes.includes('longtask')
    ? new PerformanceObserver((list) => longTasks.push(...list.getEntries()))
    : null;
  observer?.observe({ type: 'longtask' });
  let root;
  let appended = 0;
  function update(index, append = false) {
    let cards = '';
    for (let n = 0; n < rows; n++) {
      const body =
        site === 'rednote' || site === 'xiaohongshu'
          ? '<span class="note-content">' + text + '</span>'
          : text;
      cards += '<div data-keep class="' + content + '">' + body + index + '-' + n + '</div>';
    }
    cards += '<div data-block ' + promotion + '>广告 · 品牌合作</div>';
    if (site === 'bilibili') {
      cards +=
        '<div data-block class="feed-card"><div class="bili-video-card bili-live-card">直播推荐</div></div>';
    }
    if (!append && site === 'douyin') {
      cards +=
        '<div data-e2e="feed-active-video" class="basePlayerContainer"><div class="xgplayer">' +
        '<video controls></video><div data-e2e="video-desc">' +
        text +
        index +
        '</div>' +
        '<div class="xgplayer-immersive-switch-setting"><button class="xg-switch" id="clear" aria-checked="false">清屏</button></div>' +
        '<div class="danmaku-switch"><button id="danmaku" role="switch" aria-checked="true">弹幕</button></div>' +
        '<div class="xgplayer-controls"><button id="volume">音量</button></div></div></div>';
    }
    if (append) {
      root.insertAdjacentHTML('beforeend', cards);
      appended++;
      return;
    }
    appended = 0;
    root.innerHTML = cards;
    for (const button of root.querySelectorAll('button')) {
      button.addEventListener('click', () => {
        if (button.id === 'volume') button.dataset.touched = 'yes';
        else button.ariaChecked = button.ariaChecked === 'true' ? 'false' : 'true';
      });
    }
  }
  function replace(index) {
    const previous = root;
    root = document.createElement('div');
    root.className = feed;
    update(index);
    const wrapper = document.createElement('div');
    wrapper.append(root);
    if (previous) previous.parentNode.replaceWith(wrapper);
    else document.body.append(wrapper);
  }
  function verify(enabled) {
    const visible = (node) =>
      node?.isConnected &&
      node.getClientRects().length > 0 &&
      getComputedStyle(node).visibility === 'visible';
    const kept = [...root.querySelectorAll('[data-keep]')];
    const blocked = [...root.querySelectorAll('[data-block]')];
    const failures = [];
    if (
      kept.length !== rows * (1 + appended) ||
      kept.some((node) => !visible(node) || !node.textContent.includes(text))
    )
      failures.push('lost-native-content');
    if (
      blocked.length !== (site === 'bilibili' ? 2 : 1) * (1 + appended) ||
      blocked.some((node) => !!visible(node) === enabled)
    )
      failures.push(enabled ? 'target-visible' : 'target-not-restored');
    if (site === 'douyin') {
      if (root.querySelector('#clear')?.ariaChecked !== String(enabled))
        failures.push('clear-screen');
      if (root.querySelector('#danmaku')?.ariaChecked !== String(!enabled))
        failures.push('danmaku');
      const volume = root.querySelector('#volume');
      if (
        !visible(volume) ||
        volume.dataset.touched ||
        !visible(root.querySelector('video[controls]'))
      )
        failures.push('native-player');
    }
    if (
      !enabled &&
      document.querySelector(
        'style[data-wumen-owner], [data-wumen-hidden], [data-wumen-live-hidden]',
      )
    )
      failures.push('pause-cleanup');
    return failures;
  }
  window.matrixFixture = {
    update,
    replace,
    verify,
    readTasks() {
      if (!observer) return null;
      const tasks = [...longTasks, ...observer.takeRecords()];
      longTasks.length = 0;
      const durations = tasks.map((task) => task.duration);
      return {
        count: tasks.length,
        totalMs: durations.reduce((a, b) => a + b, 0),
        maxMs: Math.max(0, ...durations),
      };
    },
  };
}

async function diagnose(worker, tabId) {
  const result = await worker.evaluate(
    (id) => globalThis.chrome.tabs.sendMessage(id, { type: 'wumen:get-diagnostics' }),
    tabId,
  );
  if (!result?.ok || !result.diagnostics) throw new Error('No content diagnostics');
  return result.diagnostics;
}

async function toggle(worker, site, enabled) {
  await worker.evaluate(
    async ({ site, enabled }) => {
      const storage = globalThis.chrome.storage.local;
      const key = 'wumen.settings.v2';
      const state = (await storage.get(key))[key] ?? { schemaVersion: 2, sites: {} };
      state.sites[site] = { ...state.sites[site], enabled };
      await storage.set({ [key]: state });
    },
    { site, enabled },
  );
}

function measurements(start, end) {
  const before = start.corePerformance;
  const after = end.corePerformance;
  if (before.generation !== after.generation)
    throw new Error('Unexpected navigation during measurement');
  const delta = (a, b, k) =>
    Number.isFinite(a?.[k]) && Number.isFinite(b?.[k]) && b[k] >= a[k] ? b[k] - a[k] : null;
  const diff = (a, b, keys) => Object.fromEntries(keys.map((k) => [k, delta(a, b, k)]));
  const r = after.ruleExecution;
  const g = after.gatePerformance;
  const timing = (v, count) =>
    count ? { samples: Math.min(count, 120), p50Ms: v.p50Ms, p95Ms: v.p95Ms } : null;
  const rule = r
    ? diff(before.ruleExecution, r, [
        'initialRuns',
        'refreshRuns',
        'incrementalRuns',
        'fullPageScans',
        'subtreeQueries',
        'incrementalNodes',
        'uniqueIncrementalNodes',
      ])
    : null;
  if (rule) {
    rule.generationDuplicateRatio = r.incrementalNodes
      ? 1 - r.uniqueIncrementalNodes / r.incrementalNodes
      : null;
    rule.fallbacks = r.fallbacks
      .map((entry) => {
        const old = before.ruleExecution.fallbacks.find((item) => item.reason === entry.reason) ?? {
          runs: 0,
          durationMs: 0,
        };
        return { reason: entry.reason, ...diff(old, entry, ['runs', 'durationMs']) };
      })
      .filter((item) => item.runs !== 0);
  }
  return {
    generation: after.generation,
    pageType: after.pageType,
    pageState: after.pageState ?? null,
    ruleEngine: diff(start.performance, end.performance, ['totalRuns', 'selectorScans']),
    ruleExecution: rule,
    gate: g
      ? diff(before.gatePerformance, g, [
          'evaluations',
          'probeQueries',
          'subtreeQueries',
          'classificationQueries',
          'totalMs',
        ])
      : null,
    ...diff(before, after, ['legacyFallbackRuns', 'legacyFallbackMs']),
    enhancementNodeVisits: delta(before.scheduler, after.scheduler, 'processedNodes'),
    rollingAtEnd: {
      ruleMs: timing(end.performance, end.performance.totalRuns),
      gateMs: timing(g, g?.evaluations),
      lastQueueDelayMs: after.scheduler.lastQueueDelayMs ?? null,
      maxQueueDelayMs: after.scheduler.maxQueueDelayMs ?? null,
    },
  };
}

async function browser(cdp) {
  const { usedSize } = await cdp.send('Runtime.getHeapUsage');
  const { metrics } = await cdp.send('Performance.getMetrics');
  return {
    heapBytes: usedSize,
    rendererListeners: metrics.find((m) => m.name === 'JSEventListeners')?.value ?? null,
  };
}

async function trial(input, site) {
  const url = sites[site];
  const context = await chromium.launchPersistentContext('', {
    executablePath: chromium.executablePath(),
    headless: true,
    locale: 'zh-CN',
    args: [
      '--disable-background-networking',
      '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND',
      '--disable-extensions-except=' + input.dir,
      '--load-extension=' + input.dir,
    ],
  });
  try {
    let served = 0;
    await context.route('**/*', (route) => {
      if (route.request().url() === url && route.request().isNavigationRequest()) {
        served++;
        return route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: '<!doctype html><html><body></body></html>',
        });
      }
      return route.abort();
    });
    const match = (w) =>
      new URL(w.url()).protocol === 'chrome-extension:' &&
      new URL(w.url()).pathname === '/' + input.worker;
    const worker =
      context.serviceWorkers().find(match) ??
      (await context.waitForEvent('serviceworker', { predicate: match, timeout: 15000 }));
    const page = context.pages()[0] ?? (await context.newPage());
    const cdp = await context.newCDPSession(page);
    const { product } = await cdp.send('Browser.getVersion');
    if (browserVersion && browserVersion !== product) throw new Error('Browser version changed');
    browserVersion = product;
    await cdp.send('Performance.enable');
    const probe = await navigate(page, cdp, input.scripts, worker, url);
    await page.evaluate(installFixture, { site, rows: config.rows });
    await page.waitForTimeout(950);
    const id = await worker.evaluate(
      async (url) => (await globalThis.chrome.tabs.query({})).find((tab) => tab.url === url)?.id,
      url,
    );
    if (!Number.isInteger(id)) throw new Error('No matched fixture tab');
    const read = () => diagnose(worker, id);
    const tasks = () => page.evaluate(() => window.matrixFixture.readTasks());
    const verify = (enabled) =>
      page.evaluate((enabled) => window.matrixFixture.verify(enabled), enabled);
    const health = (d, running = true) => {
      const failures = [];
      if (d.siteId !== site || d.running !== running || d.errors.length) failures.push('adapter');
      if (running && (d.status !== 'running' || !d.observerActive)) failures.push('status');
      if (
        running &&
        d.corePerformance?.pageState !== undefined &&
        d.corePerformance.pageState !== 'ready'
      )
        failures.push('context');
      if (running && d.corePerformance?.gateAllowed === false) failures.push('gate');
      return failures;
    };
    async function measure(work) {
      const before = await read();
      await probe();
      await tasks();
      const start = await browser(cdp);
      const time = performance.now();
      const failures = await work();
      const elapsedMs = performance.now() - time;
      const end = await browser(cdp);
      const trace = await probe();
      const longTasks = await tasks();
      const after = await read();
      failures.push(...health(after));
      if (trace.activeObservers !== 1) failures.push('native-observer-count');
      return {
        status: failures.length ? 'FAIL' : 'PASS',
        failures,
        elapsedMs,
        trace,
        longTasks,
        browser: { start, end, heapGrowthBytes: end.heapBytes - start.heapBytes },
        diagnostics: measurements(before, after),
        resources: after.resourceCounters,
      };
    }
    const delayedRoot = await measure(async () => {
      await page.evaluate(() => window.matrixFixture.replace(0));
      await page.waitForTimeout(1150);
      return verify(true);
    });
    async function churn(append) {
      return measure(async () => {
        const failures = [];
        for (let batch = 1; batch <= (append ? config.appendBatches : config.batches); batch++) {
          await page.evaluate(({ batch, append }) => window.matrixFixture.update(batch, append), {
            batch,
            append,
          });
          await page.waitForTimeout(config.cadenceMs);
          failures.push(...(await verify(true)).map((reason) => batch + '-' + reason));
        }
        await page.waitForTimeout(750);
        failures.push(...(await verify(true)));
        return failures;
      });
    }
    const append = await churn(true);
    const hot = await churn(false);
    const routeFailures = [];
    const cycles = [];
    const lifecycleStart = await browser(cdp);
    for (let cycle = 1; cycle <= config.cyclesPerSite; cycle++) {
      const failures = [];
      const before = await read();
      await probe();
      const next = new URL(url);
      if (site === 'douyin') next.searchParams.set('modal_id', String(cycle + 100));
      else if (site === 'zhihu') next.pathname = '/question/' + (cycle + 100);
      else next.searchParams.set('page', String(cycle + 1));
      await page.evaluate(
        ({ path, cycle }) => {
          history.pushState({}, '', path);
          window.matrixFixture.replace(cycle);
        },
        { path: next.pathname + next.search, cycle },
      );
      await page.waitForTimeout(500);
      const routeTrace = await probe();
      const routed = await read();
      if (routed.corePerformance?.generation !== before.corePerformance?.generation + 1)
        failures.push('route-generation');
      failures.push(...[...health(routed), ...(await verify(true))].map((v) => 'route-' + v));
      await probe();
      await toggle(worker, site, false);
      await page.waitForTimeout(130);
      const pauseTrace = await probe();
      const paused = await read();
      const off = paused.resourceCounters;
      failures.push(
        ...[...health(paused, false), ...(await verify(false))].map((v) => 'pause-' + v),
      );
      if (
        pauseTrace.activeObservers !== 0 ||
        off.ledgerEntries ||
        off.pendingTasks ||
        off.pageContexts ||
        off.domResources ||
        off.observerSubscriptions ||
        off.timers ||
        off.animationFrames
      )
        failures.push('pause-resources');
      await probe();
      await toggle(worker, site, true);
      await page.waitForTimeout(460);
      const resumeTrace = await probe();
      const resumed = await read();
      failures.push(...[...health(resumed), ...(await verify(true))].map((v) => 'resume-' + v));
      if (resumeTrace.activeObservers !== 1 || routeTrace.activeObservers !== 1)
        failures.push('observer-count');
      const counts = resumed.resourceCounters;
      for (const key of [
        'eventListeners',
        'observerSubscriptions',
        'pageContexts',
        'domResources',
        'ledgerEntries',
      ]) {
        if (cycles.length && counts[key] !== cycles[0].resources[key])
          failures.push('changed-' + key);
      }
      if (failures.length) routeFailures.push({ cycle, failures });
      cycles.push({
        routeTrace,
        pauseTrace,
        resumeTrace,
        resources: counts,
        pausedResources: off,
        routeGateQueries: routed.corePerformance.gatePerformance?.probeQueries ?? null,
        routeRuleRuns: routed.performance.totalRuns,
      });
    }
    if (served !== 1) throw new Error('Unexpected navigation count');
    const lifecycleEnd = await browser(cdp);
    const phases = {};
    for (const key of ['routeTrace', 'pauseTrace', 'resumeTrace']) {
      const entries = cycles.map((c) => c[key]);
      const total = (k) => entries.reduce((sum, v) => sum + v[k], 0);
      phases[key] = Object.fromEntries(
        ['observerCallbacks', 'mutationRecords', 'documentQueries', 'subtreeQueries'].map((k) => [
          k,
          total(k),
        ]),
      );
    }
    const lifecycle = {
      status: routeFailures.length ? 'FAIL' : 'PASS',
      failures: routeFailures,
      cycles: cycles.length,
      ...phases,
      routeRuleRuns: cycles.reduce((sum, c) => sum + c.routeRuleRuns, 0),
      routeGateQueries: cycles.every((c) => Number.isFinite(c.routeGateQueries))
        ? cycles.reduce((sum, c) => sum + c.routeGateQueries, 0)
        : null,
      firstResources: cycles[0].resources,
      lastResources: cycles.at(-1).resources,
      lastPaused: cycles.at(-1).pausedResources,
      browser: {
        start: lifecycleStart,
        end: lifecycleEnd,
        heapGrowthBytes: lifecycleEnd.heapBytes - lifecycleStart.heapBytes,
      },
    };
    return {
      status: [delayedRoot, append, hot, lifecycle].every((phase) => phase.status === 'PASS')
        ? 'PASS'
        : 'FAIL',
      delayedRoot,
      append,
      hot,
      lifecycle,
    };
  } finally {
    await context.close();
  }
}

function compare(a, b) {
  if (a.status !== 'PASS' || b.status !== 'PASS') return null;
  const keys = [
    'observerCallbacks',
    'mutationRecords',
    'uniqueNodes',
    'documentQueries',
    'subtreeQueries',
    'selectorQueries',
  ];
  const result = Object.fromEntries(keys.map((k) => [k, b.trace[k] - a.trace[k]]));
  result.ruleRuns = b.diagnostics.ruleEngine.totalRuns - a.diagnostics.ruleEngine.totalRuns;
  return result;
}

const builds = { baseline: await build(values.baseline) };
if (!checkOnly) {
  builds.candidate = await build(values.candidate);
  if (builds.baseline.identity.treeSha256 === builds.candidate.identity.treeSha256)
    throw new Error('Identical builds cannot be used for acceptance');
}
const report = {
  schemaVersion: 1,
  measuredAt: new Date().toISOString(),
  status: 'NOT_EXECUTED',
  mode: checkOnly ? 'harness check' : 'offline paired fixture',
  environment: {
    node: process.version,
    chromium: null,
    platform: process.platform,
    cpu: cpus()[0]?.model,
    parallelism: availableParallelism(),
  },
  builds: Object.fromEntries(Object.entries(builds).map(([key, b]) => [key, b.identity])),
  config,
  method: [
    'Synthetic top-frame documents, fresh profile per build and site. All network requests blocked except the locally fulfilled navigation. No live acceptance.',
    'One sample per build/site, alternating build order by site. Delayed plain div after 950 ms. Append adds rows, hot replaces all rows including the active Douyin player. Both check native content and hidden targets every batch. Lifecycle replaces root via pushState, pauses in extension storage, then resumes.',
    'Status covers candidate behavior and lifecycle checks. Baseline failures remain explicit. Deltas are candidate minus baseline only for phases where both behaviors passed. No timing threshold or statistical significance implied.',
    'CDP instruments MutationObserver and document/element querySelector(All) in the isolated content-script realm only. Both builds incur probe overhead. documentQueries includes body and documentElement. Excludes matches/closest, fragments and stylesheet matching. Diagnostic reads excluded.',
    'Mutation records count both callback delivery and takeRecords. uniqueNodes counts distinct targets and added/removed nodes within a phase, including text. duplicateReferenceRatio is 1 - uniqueNodes/nodeReferences, not execution cost.',
    'RuleExecution incrementalNodes counts candidate visits. uniqueIncrementalNodes is newly seen since the phase started in the same generation. generationDuplicateRatio uses the full generation. enhancementNodeVisits counts scheduler reports by enhancements only.',
    'Legacy selectorScans in alpha.1 and expanded selectorScans in alpha.2 are not interchangeable. Use trace.documentQueries for cross-build document-level counts. Fallback batches and fallback rule calls are separate. Reason timing is per rule.',
    'Gate probeQueries counts document lookups, separate from media subtree queries and classification. Rolling p50/p95 include initialization and at most the last 120 generation samples. Scheduler delay includes the intentional delay and is runtime-wide.',
    'Long tasks, heap and renderer listeners include the page. No forced GC. Resource counters are logical runtime snapshots, activeObservers tracks native observe/disconnect. Null means missing data, no samples, undefined ratio or invalid comparison, never zero.',
  ],
  sites: {},
};
for (const [index, site] of Object.keys(sites).entries()) {
  const order = Object.keys(builds);
  if (index % 2) order.reverse();
  const pair = { order };
  report.sites[site] = pair;
  for (const label of order) {
    console.info(site, label);
    const result = await trial(builds[label], site);
    pair[label] = result;
    console.info(
      result.status,
      result.delayedRoot.failures,
      result.append.failures,
      result.hot.failures,
      result.lifecycle.failures[0] ?? '',
    );
  }
  if (!checkOnly)
    pair.delta = Object.fromEntries(
      ['delayedRoot', 'append', 'hot'].map((key) => [
        key,
        compare(pair.baseline[key], pair.candidate[key]),
      ]),
    );
}
report.environment.chromium = browserVersion;
for (const b of Object.values(builds)) {
  if ((await build(b.dir)).identity.treeSha256 !== b.identity.treeSha256)
    throw new Error('Build changed during trace');
}
if (!checkOnly)
  report.status = Object.values(report.sites).every((pair) => pair.candidate.status === 'PASS')
    ? 'PASS'
    : 'FAIL';
await mkdir(path.dirname(values.out), { recursive: true });
await writeFile(values.out, JSON.stringify(report, null, 2) + '\n');
if (report.status === 'FAIL') process.exitCode = 1;
