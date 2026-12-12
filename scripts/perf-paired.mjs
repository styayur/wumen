import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile, readdir, realpath } from 'node:fs/promises';
import { availableParallelism, cpus, release } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const USAGE = 'node scripts/perf-paired.mjs --rc2=ABS_DIR --alpha=ABS_DIR [--pairs=3]';
// The real origin is needed exclusively for MV3 content-script matching. No request is forwarded.
const URL_FIXTURE = 'https://www.bilibili.com/';
const FIXTURE = await readFile(new URL('../tests/fixtures/bilibili-feed.html', import.meta.url));
const WORK = { batches: 24, cardsPerBatch: 20, cadenceMs: 240, tailMs: 1500, warmupMs: 1500 };
const PROBE = '__wumenPairedObserver';
const unavailable = (reason) => ({ status: 'unavailable', reason });
const value = (data, source) => ({ status: 'ok', value: data, source });
const message = (error) => (error instanceof Error ? error.message : String(error));
const numeric = (n) => typeof n === 'number' && Number.isFinite(n);
const hidden = 'data-wumen-live-hidden';

async function hashTree(dir, hash, prefix = '') {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const relative = prefix + entry.name;
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await hashTree(absolute, hash, relative + '/');
    } else if (entry.isFile()) {
      const bytes = await readFile(absolute);
      hash
        .update(JSON.stringify([relative, bytes.length]))
        .update('\n')
        .update(bytes);
    } else {
      throw new Error(`Not a clean unpacked extension: ${absolute}`);
    }
  }
}

async function buildInput(dir) {
  if (!dir || !path.isAbsolute(dir)) throw new Error('Both extension paths must be absolute');
  const directory = await realpath(dir);
  if (directory.includes(',')) throw new Error('Chromium extension paths cannot contain commas');
  const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8'));
  const scripts = manifest.content_scripts?.flatMap((entry) => entry.js ?? []);
  if (manifest.manifest_version !== 3 || !manifest.background?.service_worker || !scripts?.length) {
    throw new Error(
      `Expected an unpacked MV3 build with content scripts and a worker: ${directory}`,
    );
  }
  const hash = createHash('sha256');
  await hashTree(directory, hash);
  return {
    directory,
    version: manifest.version,
    versionName: manifest.version_name ?? null,
    treeSha256: hash.digest('hex'),
    worker: manifest.background.service_worker,
    scripts,
  };
}

// Runs in the content script's own realm, before its first statement. Patching the
// fixture's main world would miss Chrome's isolated-world MutationObservers.
function installObserverProbe(key) {
  const Native = globalThis.MutationObserver;
  let callbacks = 0;
  let created = 0;
  Object.defineProperty(globalThis, key, { value: () => ({ callbacks, created }) });
  globalThis.MutationObserver = new Proxy(Native, {
    construct(target, [callback], newTarget) {
      if (typeof callback !== 'function') return Reflect.construct(target, [callback], newTarget);
      const observer = Reflect.construct(
        target,
        [
          function (...args) {
            callbacks += 1;
            return Reflect.apply(callback, this, args);
          },
        ],
        newTarget,
      );
      created += 1;
      return observer;
    },
  });
}

async function armObserverProbe(cdp, origin, scripts) {
  const expected = new Set(scripts.map((file) => new URL(file, origin).href));
  const parsed = new Map();
  const worlds = new Set();
  let error;
  let pending = Promise.resolve();
  const onScript = ({ scriptId, url, executionContextId }) => {
    if (expected.has(url)) parsed.set(scriptId, executionContextId);
  };
  const onPaused = ({ callFrames }) => {
    pending = (async () => {
      try {
        const frame = callFrames[0];
        const world = parsed.get(frame?.location.scriptId);
        if (world === undefined || worlds.has(world)) return;
        const installed = await cdp.send('Debugger.evaluateOnCallFrame', {
          callFrameId: frame.callFrameId,
          expression: `(${installObserverProbe.toString()})(${JSON.stringify(PROBE)})`,
        });
        if (installed.exceptionDetails) throw new Error('Could not install observer hook');
        worlds.add(world);
      } catch (failure) {
        error = message(failure);
      } finally {
        await cdp.send('Debugger.resume').catch(() => {});
      }
    })();
  };
  let armed = false;
  try {
    await cdp.send('Runtime.enable');
    cdp.on('Debugger.scriptParsed', onScript);
    cdp.on('Debugger.paused', onPaused);
    await cdp.send('Debugger.enable');
    for (const url of expected)
      await cdp.send('Debugger.setBreakpointByUrl', { url, lineNumber: 0 });
    armed = true;
  } catch (failure) {
    error = message(failure);
    await cdp.send('Debugger.disable').catch(() => {});
  }
  return {
    async disarm() {
      await pending;
      if (armed) await cdp.send('Debugger.disable');
      cdp.off('Debugger.scriptParsed', onScript);
      cdp.off('Debugger.paused', onPaused);
    },
    async sample() {
      if (error) return unavailable(error);
      if (!worlds.size) return unavailable('No manifest content-script realm was hooked');
      try {
        let callbacks = 0;
        let created = 0;
        for (const contextId of worlds) {
          const result = await cdp.send('Runtime.evaluate', {
            contextId,
            expression: `globalThis[${JSON.stringify(PROBE)}]()`,
            returnByValue: true,
          });
          const counters = result.result.value;
          if (!numeric(counters?.callbacks) || !numeric(counters?.created)) {
            return unavailable('Observer probe could not be read');
          }
          callbacks += counters.callbacks;
          created += counters.created;
        }
        if (!created) return unavailable('Probe did not see any observer constructed');
        return value(
          callbacks,
          'Native MutationObserver callback entries in hooked content-script realms',
        );
      } catch (failure) {
        return unavailable(message(failure));
      }
    },
  };
}

async function diagnostic(worker) {
  try {
    const response = await worker.evaluate(async (url) => {
      const api = globalThis.chrome;
      const tab = (await api.tabs.query({})).find((candidate) => candidate.url === url);
      if (tab?.id === undefined) throw new Error('Fixture tab missing');
      return api.tabs.sendMessage(tab.id, { type: 'wumen:get-diagnostics' });
    }, URL_FIXTURE);
    if (response?.ok && response.diagnostics?.running) return { data: response.diagnostics };
    return { reason: 'Running adapter diagnostics not returned' };
  } catch (error) {
    return { reason: message(error) };
  }
}

function snapshotField(snapshot, field, source) {
  return numeric(field)
    ? value(field, source)
    : unavailable(snapshot.reason ?? `Missing ${source}`);
}

function delta(before, after, monotonic = false) {
  if (before.status !== 'ok') return unavailable(`Before: ${before.reason}`);
  if (after.status !== 'ok') return unavailable(`After: ${after.reason}`);
  const difference = after.value - before.value;
  return monotonic && difference < 0
    ? unavailable('Counter reset during workload')
    : value(difference, after.source);
}

async function browserSnapshot(cdp, perfEnabled) {
  let listeners = unavailable('CDP Performance metrics unavailable');
  let heap;
  if (perfEnabled) {
    try {
      const { metrics } = await cdp.send('Performance.getMetrics');
      const count = metrics.find(({ name }) => name === 'JSEventListeners')?.value;
      if (numeric(count))
        listeners = value(count, 'CDP JSEventListeners (renderer-wide DOM listeners)');
    } catch (error) {
      listeners = unavailable(message(error));
    }
  }
  try {
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    heap = numeric(usedSize)
      ? value(usedSize, 'CDP Runtime.getHeapUsage.usedSize (isolate bytes)')
      : unavailable('Missing usedSize');
  } catch (error) {
    heap = unavailable(message(error));
  }
  return { listeners, heap };
}

async function trial(input, executablePath) {
  const context = await chromium.launchPersistentContext('', {
    executablePath,
    headless: true,
    locale: 'zh-CN',
    viewport: { width: 1280, height: 720 },
    serviceWorkers: 'allow', // Required for the extension; the fixture contains no scripts.
    args: [
      '--disable-background-networking',
      '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND',
      `--disable-extensions-except=${input.directory}`,
      `--load-extension=${input.directory}`,
    ],
  });
  try {
    let fixtureServed = 0;
    await context.route('**/*', (route) => {
      if (route.request().url() === URL_FIXTURE && route.request().isNavigationRequest()) {
        fixtureServed += 1;
        return route.fulfill({ body: FIXTURE, contentType: 'text/html; charset=utf-8' });
      }
      return route.abort();
    });
    const isWorker = (worker) =>
      worker.url().startsWith('chrome-extension://') &&
      new URL(worker.url()).pathname === new URL(input.worker, 'https://example.invalid/').pathname;
    const worker =
      context.serviceWorkers().find(isWorker) ??
      (await context.waitForEvent('serviceworker', {
        predicate: isWorker,
        timeout: 20000,
      }));
    const page = context.pages()[0] ?? (await context.newPage());
    const cdp = await context.newCDPSession(page);
    const version = await cdp.send('Browser.getVersion');
    const probe = await armObserverProbe(cdp, worker.url(), input.scripts);
    const perfEnabled = await cdp.send('Performance.enable').then(
      () => true,
      () => false,
    );
    try {
      await page.goto(URL_FIXTURE, { waitUntil: 'load' });
      await page.waitForSelector(`#live-card[${hidden}]`, { state: 'attached', timeout: 10000 });
    } finally {
      await probe.disarm();
    }
    if (fixtureServed !== 1)
      throw new Error(`Expected one locally fulfilled fixture, got ${fixtureServed}`);
    await page.waitForTimeout(WORK.warmupMs);
    const diagBefore = await diagnostic(worker);
    const observerBefore = await probe.sample();
    const browserBefore = await browserSnapshot(cdp, perfEnabled);
    const workload = await page.evaluate(
      async ({ work, marker }) => {
        let observer;
        let observationError;
        const entries = [];
        try {
          if (!globalThis.PerformanceObserver?.supportedEntryTypes.includes('longtask'))
            throw new Error('Long Tasks API unsupported');
          observer = new PerformanceObserver((list) => entries.push(...list.getEntries()));
          observer.observe({ type: 'longtask' });
        } catch (error) {
          observationError = String(error);
        }
        const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const feed = document.querySelector('#recommend');
        let previous = [];
        const start = performance.now();
        for (let batch = 0; batch < work.batches; batch += 1) {
          for (const card of previous) card.remove();
          const fragment = document.createDocumentFragment();
          previous = [];
          for (let i = 0; i < work.cardsPerBatch; i += 1) {
            const card = document.createElement('div');
            card.className = 'feed-card';
            card.innerHTML = `<div class="bili-video-card${i % 5 === 0 ? ' bili-live-card' : ''}"><span>Card ${batch}-${i}</span></div>`;
            previous.push(card);
            fragment.appendChild(card);
          }
          feed.appendChild(fragment);
          await sleep(work.cadenceMs);
          // Recycle cards by changing their evidence in place.
          for (const [i, card] of previous.entries()) {
            card.firstElementChild.classList.toggle('bili-live-card', i % 5 === 1);
          }
          await sleep(work.cadenceMs);
        }
        await sleep(work.tailMs);
        const end = performance.now();
        if (observer) {
          // Give a long task finishing at the end boundary time to become observable.
          await sleep(100);
          entries.push(...observer.takeRecords());
          observer.disconnect();
        }
        const durations = entries
          .filter((entry) => entry.startTime >= start && entry.startTime < end)
          .map((entry) => entry.duration);
        return {
          elapsedMs: end - start,
          finalCorrectlyClassified: previous.filter(
            (card, i) => card.hasAttribute(marker) === (i % 5 === 1),
          ).length,
          longTasks: observationError
            ? { status: 'unavailable', reason: observationError }
            : {
                status: 'ok',
                source: 'Page Long Tasks API (all attribution)',
                value: {
                  count: durations.length,
                  totalMs: durations.reduce((sum, ms) => sum + ms, 0),
                  maxMs: Math.max(0, ...durations),
                },
              },
        };
      },
      { work: WORK, marker: hidden },
    );
    const browserAfter = await browserSnapshot(cdp, perfEnabled);
    const observerAfter = await probe.sample();
    const diagAfter = await diagnostic(worker);
    const before = diagBefore.data;
    const after = diagAfter.data;
    const obsCallbacks = delta(observerBefore, observerAfter, true);
    const count = (field, source) =>
      delta(
        snapshotField(diagBefore, field(before), source),
        snapshotField(diagAfter, field(after), source),
        true,
      );
    const runCount = count((d) => d?.performance?.totalRuns, 'EnginePerformance.totalRuns');
    const timing = after?.performance;
    const reset =
      before?.corePerformance?.generation !== after?.corePerformance?.generation ||
      (numeric(before?.applyCount) &&
        numeric(after?.applyCount) &&
        after.applyCount < before.applyCount);
    const timings =
      !reset &&
      runCount.status === 'ok' &&
      runCount.value > 0 &&
      numeric(timing?.p50Ms) &&
      numeric(timing?.p95Ms)
        ? value(
            { p50Ms: timing.p50Ms, p95Ms: timing.p95Ms, samples: Math.min(timing.totalRuns, 120) },
            'EnginePerformance rolling latest 120 runs (may include warm-up)',
          )
        : unavailable(
            reset ? 'Engine generation changed' : 'Engine timing or workload runs unavailable',
          );
    const resources = (field) => ({
      before: snapshotField(
        diagBefore,
        before?.resourceCounters?.[field],
        `resourceCounters.${field}`,
      ),
      after: snapshotField(
        diagAfter,
        after?.resourceCounters?.[field],
        `resourceCounters.${field}`,
      ),
    });
    return {
      browser: version,
      valid: workload.finalCorrectlyClassified === WORK.cardsPerBatch,
      ...workload,
      ruleRunMs: timings,
      ruleRuns: reset ? unavailable('Engine generation changed') : runCount,
      selectorScans: reset
        ? unavailable('Engine generation changed')
        : count(
            (d) => d?.performance?.selectorScans,
            'EnginePerformance.selectorScans (rule engine only)',
          ),
      domObserverCallbacks: obsCallbacks,
      incrementalNodes: count(
        (d) => d?.corePerformance?.scheduler?.processedNodes,
        'TaskScheduler.processedNodes (repeat processing counts again)',
      ),
      heapBytes: {
        before: browserBefore.heap,
        after: browserAfter.heap,
        growth: delta(browserBefore.heap, browserAfter.heap),
      },
      resources: {
        observers: resources('mutationObservers'),
        listeners: resources('eventListeners'),
        timers: resources('timers'),
        rendererDomListeners: {
          before: browserBefore.listeners,
          after: browserAfter.listeners,
          growth: delta(browserBefore.listeners, browserAfter.listeners),
        },
      },
      diagnosticErrors: after?.errors ?? null,
    };
  } finally {
    await context.close();
  }
}

function compare(rc2, alpha) {
  const keys = {
    p50Ms: (r) => r.ruleRunMs.value?.p50Ms,
    p95Ms: (r) => r.ruleRunMs.value?.p95Ms,
    ruleRuns: (r) => r.ruleRuns.value,
    selectorScans: (r) => r.selectorScans.value,
    domObserverCallbacks: (r) => r.domObserverCallbacks.value,
    incrementalNodes: (r) => r.incrementalNodes.value,
    longTaskCount: (r) => r.longTasks.value?.count,
    longTaskTotalMs: (r) => r.longTasks.value?.totalMs,
    heapGrowthBytes: (r) => r.heapBytes.growth.value,
    rendererDomListenerGrowth: (r) => r.resources.rendererDomListeners.growth.value,
  };
  return Object.fromEntries(
    Object.entries(keys).map(([key, read]) => {
      const a = read(rc2);
      const b = read(alpha);
      const reason =
        !rc2.valid || !alpha.valid
          ? 'Workload correctness check failed'
          : 'One or both sides unavailable';
      return [
        key,
        rc2.valid && alpha.valid && numeric(a) && numeric(b)
          ? value(b - a, 'alpha minus RC2')
          : unavailable(reason),
      ];
    }),
  );
}

async function main() {
  const { values: args } = parseArgs({
    options: {
      rc2: { type: 'string' },
      alpha: { type: 'string' },
      pairs: { type: 'string', default: '3' },
      help: { type: 'boolean' },
    },
  });
  if (args.help) {
    process.stdout.write(
      `${USAGE}\nWrites a paired JSON report to stdout; progress goes to stderr.\n`,
    );
    return;
  }
  const pairs = Number(args.pairs);
  if (!/^\d+$/.test(args.pairs) || pairs < 1 || pairs > 20)
    throw new Error('--pairs must be an integer in [1, 20]');
  const rc2 = await buildInput(args.rc2);
  const alpha = await buildInput(args.alpha);
  if (rc2.directory === alpha.directory)
    throw new Error('Provide two separate unpacked directories');
  const executablePath = chromium.executablePath();
  const report = {
    schemaVersion: 1,
    measuredAt: new Date().toISOString(),
    inputs: { rc2, alpha },
    identicalBuildBytes: rc2.treeSha256 === alpha.treeSha256,
    environment: {
      executablePath,
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      osRelease: release(),
      cpu: cpus()[0]?.model,
      logicalParallelism: availableParallelism(),
    },
    workload: {
      url: URL_FIXTURE,
      fixtureSha256: createHash('sha256').update(FIXTURE).digest('hex'),
      ...WORK,
    },
    limitations: [
      'One synthetic Bilibili feed, no SPA navigation or other platforms. Sequential fresh browser profiles, alternating build order; same requested cadence, not exact wall-clock timing.',
      'Versions are caller labels; tree hashes identify bytes, not commits. Identical bytes are useful only as a harness self-check.',
      'Engine percentile samples are not workload-only or pooled across pairs. Selector scans exclude enhancement/gate queries not counted by EnginePerformance.',
      'Observer counts are actual callback entries, not observer registration counts, records, or debounced rule runs. CDP startup hook wraps MutationObserver in the extension realm for both builds and may add overhead.',
      'Incremental node counts use only the extension scheduler counter, not added nodes, unique mutation targets, or total work by legacy rules.',
      'Long tasks and CDP heap and DOM listener metrics are not extension-only. Heap growth includes fixture allocations and uncontrolled GC; it is not evidence of a leak.',
      'Diagnostic resource counters have build-specific coverage, and are not compared with one another. Missing fields (e.g. untracked timers) are unavailable, not zero.',
    ],
    pairs: [],
  };
  let browser;
  for (let pair = 1; pair <= pairs; pair += 1) {
    const order = pair % 2 === 1 ? ['rc2', 'alpha'] : ['alpha', 'rc2'];
    const results = {};
    for (const label of order) {
      console.error(`Pair ${pair}/${pairs} — ${label}`);
      results[label] = await trial(report.inputs[label], executablePath);
      const signature = JSON.stringify(results[label].browser);
      if (browser && browser !== signature)
        throw new Error('Browser identity changed during the paired run');
      browser = signature;
    }
    report.pairs.push({ pair, order, ...results, delta: compare(results.rc2, results.alpha) });
  }
  for (const input of [rc2, alpha]) {
    const current = await buildInput(input.directory);
    if (current.treeSha256 !== input.treeSha256) {
      throw new Error(`Build changed during the paired run: ${input.directory}`);
    }
  }
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.pairs.some((pair) => !pair.rc2.valid || !pair.alpha.valid)) process.exitCode = 1;
}

await main().catch((error) => {
  console.error(`${message(error)}\n${USAGE}`);
  process.exitCode = 1;
});
