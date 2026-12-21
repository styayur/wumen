#!/usr/bin/env node
/**
 * Long-running soak test for Wumen.
 *
 * Drives a dynamic page for a sustained period (default 30 minutes) with
 * continuous DOM insertion, virtual-list reuse, attribute churn, repeated SPA
 * navigation, modal create/destroy rounds and multi-tab switching. Every 30
 * seconds it samples CDP Performance.getMetrics (JS Heap used/total,
 * ScriptDuration, TaskDuration, LayoutCount/Duration, RecalcStyleCount/Duration,
 * Nodes, Documents, Frames, LayoutObjects, JSEventListeners, Resources), the
 * page's longtask observer, and the content script's resourceCounters (DOM
 * ledger entries, event listeners, observers, timers, tasks, contexts) plus
 * rule engine throughput.
 *
 * The JSON output records raw observations only. It deliberately does not
 * emit a pass/fail verdict: an absence of long tasks is not evidence of
 * overall performance health. Compare labels side by side
 * (e.g. v0.2.0-rc.1 vs v0.3.0-rc.1 vs v0.3.0-rc.2).
 *
 * usage: node scripts/soak-test.mjs --extension=DIR --label=NAME --out=FILE [--minutes=30]
 */

import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { buildEvidence } from './build-evidence.mjs';

function readArg(name, fallback) {
  const prefix = `--${name}=`;
  const value = process.argv.find((argument) => argument.startsWith(prefix));
  return value ? value.slice(prefix.length) : fallback;
}

const extensionArg = readArg('extension');
const extensionPath = extensionArg ? path.resolve(extensionArg) : '';
const label = readArg('label');
const outputPath = readArg('out');
const minutes = Number(readArg('minutes', '30'));
const control = extensionArg === 'none';
const scriptSha256 = control
  ? null
  : createHash('sha256')
      .update(readFileSync(path.join(extensionPath, 'content-scripts/wumen.js')))
      .digest('hex');
const legacy = process.argv.includes('--legacy');
const SAMPLE_INTERVAL_MS = 30_000;

if (!extensionArg || !label || !outputPath || !Number.isFinite(minutes) || minutes <= 0) {
  console.error(
    'usage: node scripts/soak-test.mjs --extension=DIR --label=NAME --out=FILE [--minutes=30] [--legacy]',
  );
  process.exit(1);
}

const FIXTURE = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>Wumen soak fixture</title></head>
<body>
  <div class="Modal-backdrop"></div>
  <div class="signFlowModal" id="login-modal"><div class="signFlow">登录知乎</div></div>
  <div class="AppDownloadButton" id="app-download">打开知乎 App</div>
  <div data-ad="true" id="ad-base">广告位</div>
  <article class="RichText" id="answer"><h2>长期运行正文</h2><p>用于长时观测的正文内容。</p></article>
  <div id="feed"></div>
</body></html>`;

// Pre-0.3.0 releases only inject after the user grants optional host
// permissions, which cannot be granted headlessly. `--legacy` reproduces the
// granted state on an extracted copy BEFORE launch: the manifest's optional
// host permissions become required (auto-granted by --load-extension; engine
// code untouched). v1 settings and the dynamic content-script registration the
// old release created after a grant are reproduced after the worker starts.
if (legacy) {
  const manifestPath = path.join(extensionPath, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (manifest.optional_host_permissions?.length) {
    manifest.host_permissions = manifest.optional_host_permissions;
    delete manifest.optional_host_permissions;
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    console.info('[soak] legacy manifest patched: optional host permissions promoted to required');
  }
}

const build = control ? null : buildEvidence(extensionPath);
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  locale: 'zh-CN',
  args: control
    ? []
    : [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
});

const events = { pageErrors: 0, crashes: 0, disconnected: 0 };
context.on('page', (p) => {
  p.on('crash', () => events.crashes++);
  p.on('pageerror', () => events.pageErrors++);
});
context.browser().on('disconnected', () => events.disconnected++);
const worker = control
  ? null
  : (context.serviceWorkers()[0] ??
    (await context.waitForEvent('serviceworker', { timeout: 30_000 })));

await context.route('**/*', async (route) => {
  const url = new URL(route.request().url());
  if (url.origin === 'https://www.zhihu.com') {
    await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FIXTURE });
    return;
  }
  await route.abort();
});

if (legacy) {
  await worker.evaluate(async () => {
    await globalThis.chrome.storage.local.set({
      'wumen.settings.v1': { schemaVersion: 1, sites: { zhihu: { enabled: true, features: {} } } },
    });
    await globalThis.chrome.scripting.registerContentScripts([
      {
        id: 'wumen-zhihu',
        matches: ['*://*.zhihu.com/*'],
        js: ['content-scripts/wumen.js'],
        runAt: 'document_start',
        persistAcrossSessions: true,
      },
    ]);
  });
}

const page = await context.newPage();
await page.addInitScript(() => {
  window.__longTasks = [];
  window.__longTaskSupported = false;
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__longTasks.push({ start: entry.startTime, duration: entry.duration });
      }
    }).observe({ type: 'longtask', buffered: true });
    window.__longTaskSupported = PerformanceObserver.supportedEntryTypes.includes('longtask');
  } catch {
    // Long-task observation is not available in every Chromium build.
  }
});

const browserCdp = await context.browser().newBrowserCDPSession();
const cpu = new Map();
async function cpuSeconds() {
  // A lower bound. Short-lived renderers may start and exit between observations.
  const { processInfo } = await browserCdp.send('SystemInfo.getProcessInfo');
  for (const p of processInfo) cpu.set(p.id, Math.max(cpu.get(p.id) ?? 0, p.cpuTime));
  return [...cpu.values()].reduce((sum, t) => sum + t, 0);
}
const cdp = await context.newCDPSession(page);
await cdp.send('Performance.enable');

function metricsOf(result) {
  return Object.fromEntries((result.metrics ?? []).map((metric) => [metric.name, metric.value]));
}

async function snapshot() {
  return metricsOf(await cdp.send('Performance.getMetrics'));
}

async function longTaskCount() {
  return page.evaluate(() => (window.__longTasks ?? []).length);
}

async function contentDiagnostics() {
  if (control) return null;
  try {
    const response = await worker.evaluate(async (fixtureUrl) => {
      const tabs = await globalThis.chrome.tabs.query({});
      const tab = tabs.find((candidate) => candidate.url === fixtureUrl);
      if (typeof tab?.id !== 'number') {
        return null;
      }
      return globalThis.chrome.tabs.sendMessage(tab.id, { type: 'wumen:get-diagnostics' });
    }, page.url());
    const diagnostics = response?.diagnostics ?? null;
    if (!diagnostics) {
      return null;
    }
    const counters = diagnostics.resourceCounters ?? {};
    return {
      applyCount: diagnostics.applyCount,
      p95Ms: diagnostics.performance?.p95Ms ?? null,
      totalRuns: diagnostics.performance?.totalRuns ?? null,
      selectorScans: diagnostics.performance?.selectorScans ?? null,
      ledgerEntries: counters.ledgerEntries ?? null,
      eventListeners: counters.eventListeners ?? null,
      mutationObservers: counters.mutationObservers ?? null,
      animationFrames: counters.animationFrames ?? null,
      observerSubscriptions: counters.observerSubscriptions ?? null,
      timers: counters.timers ?? null,
      pendingTasks: counters.pendingTasks ?? null,
      pageContexts: counters.pageContexts ?? null,
      domResources: counters.domResources ?? null,
      released: counters.released ?? null,
      errorCount: diagnostics.errors?.length ?? 0,
    };
  } catch {
    return null;
  }
}

// Fixture: a bounded feed plus rotating churn sources.
await page.goto('https://www.zhihu.com/question/1', { waitUntil: 'domcontentloaded' });
const injected =
  control ||
  (await page
    .waitForFunction(
      () =>
        document.querySelector('[data-wumen-hidden]') !== null ||
        document.querySelector('style[data-wumen-owner]') !== null,
      undefined,
      { timeout: 20_000 },
    )
    .then(() => true)
    .catch(() => false));
if (!injected) {
  console.error('soak-test failed: Wumen did not inject on the fixture');
  await context.close();
  process.exit(1);
}
console.info(`[soak] injected; running for ${minutes} minutes`);

async function setZhihuEnabled(enabled) {
  if (control) return;
  await worker.evaluate(async (value) => {
    const state = (await globalThis.chrome.storage.local.get('wumen.settings.v2'))[
      'wumen.settings.v2'
    ] ?? { schemaVersion: 2, sites: {} };
    state.sites.zhihu = { ...state.sites.zhihu, enabled: value };
    await globalThis.chrome.storage.local.set({ 'wumen.settings.v2': state });
  }, enabled);
}

const samples = [];
const startedAt = Date.now();
const deadline = startedAt + minutes * 60_000;
let round = 0;
let nextSampleAt = 0;

async function takeSample(phase) {
  const metrics = await snapshot();
  await cdp.send('HeapProfiler.collectGarbage');
  const postGC = await cdp.send('Runtime.getHeapUsage');
  const dom = await cdp.send('Memory.getDOMCounters');
  samples.push({
    at: new Date().toISOString(),
    events: { ...events },
    elapsedMinutes: Number(((Date.now() - startedAt) / 60_000).toFixed(2)),
    phase,
    longTasks: await longTaskCount(),
    processCpuSeconds: await cpuSeconds(),
    postGC: postGC.usedSize,
    dom,
    pages: context.pages().length,
    heap: metrics.JSHeapUsedSize,
    heapTotal: metrics.JSHeapTotalSize,
    scriptDuration: metrics.ScriptDuration,
    taskDuration: metrics.TaskDuration,
    taskOtherDuration: metrics.TaskOtherDuration,
    layoutCount: metrics.LayoutCount,
    layoutDuration: metrics.LayoutDuration,
    recalcStyleCount: metrics.RecalcStyleCount,
    recalcStyleDuration: metrics.RecalcStyleDuration,
    nodes: metrics.Nodes,
    documents: metrics.Documents,
    frames: metrics.Frames,
    layoutObjects: metrics.LayoutObjects,
    jsEventListeners: metrics.JSEventListeners,
    resources: metrics.Resources,
    content: await contentDiagnostics(),
  });
  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(
    outputPath,
    JSON.stringify({
      complete: false,
      events,
      build,
      browser: context.browser().version(),
      startedAt: new Date(startedAt).toISOString(),
      plannedMinutes: minutes,
      scriptSha256,
      label,
      samples,
    }),
  );
}

try {
  while (Date.now() < deadline) {
    round += 1;
    const phase = round % 7;
    const phaseStart = Date.now();
    await cpuSeconds();

    if (phase === 0) {
      // Bounded high-frequency insertion: the feed stays at a stable size by
      // evicting the oldest rows once the cap is exceeded.
      await page.evaluate(async (cycles) => {
        const feed = document.getElementById('feed');
        const cap = 240;
        for (let batch = 0; batch < cycles; batch += 1) {
          const fragment = document.createDocumentFragment();
          for (let index = 0; index < 20; index += 1) {
            const node = document.createElement('div');
            node.className = 'feed-item';
            node.textContent = `soak ${Date.now()}-${batch}-${index}`;
            fragment.appendChild(node);
          }
          const ad = document.createElement('div');
          ad.dataset.ad = 'true';
          ad.className = `soak-ad-${batch}`;
          ad.textContent = '插入广告';
          fragment.appendChild(ad);
          feed.appendChild(fragment);
          while (feed.childElementCount > cap) {
            feed.firstElementChild?.remove();
          }
          await new Promise((resolve) => setTimeout(resolve, 30));
        }
      }, 20);
    } else if (phase === 1) {
      // Virtual list: nodes flip between ad and normal identities forever.
      await page.evaluate(
        async ({ cycles, round }) => {
          const feed = document.getElementById('feed');
          for (let index = 0; index < 12; index += 1) {
            const row = document.createElement('div');
            row.className = 'TopstoryItem--advertCard';
            row.id = `soak-reuse-${round}-${index}`;
            row.textContent = '复用广告卡片';
            feed.appendChild(row);
          }
          const rows = Array.from(feed.querySelectorAll(`[id^="soak-reuse-${round}-"]`));
          for (let cycle = 0; cycle < cycles; cycle += 1) {
            for (const row of rows) {
              row.className = cycle % 2 === 0 ? 'normal-row' : 'TopstoryItem--advertCard';
            }
            await new Promise((resolve) => setTimeout(resolve, 40));
          }
          for (const row of rows) {
            row.className = 'normal-row';
          }
        },
        { cycles: 10, round },
      );
    } else if (phase === 2) {
      // Attribute churn on a single reused node.
      await page.evaluate(
        async ({ cycles, round }) => {
          const feed = document.getElementById('feed');
          const card = document.createElement('div');
          card.id = `soak-attr-${round}`;
          card.className = 'TopstoryItem--advertCard';
          card.textContent = '属性变化广告';
          feed.appendChild(card);
          for (let cycle = 0; cycle < cycles; cycle += 1) {
            card.className = cycle % 2 === 0 ? 'normal-row' : 'TopstoryItem--advertCard';
            await new Promise((resolve) => setTimeout(resolve, 60));
          }
          card.className = 'normal-row';
        },
        { cycles: 8, round },
      );
    } else if (phase === 3) {
      // Multi-round SPA navigation.
      await page.evaluate(
        async ({ navigations, round }) => {
          for (let index = 0; index < navigations; index += 1) {
            history.pushState({ index }, '', `/question/1?soak=${round}-${index}`);
            window.dispatchEvent(new PopStateEvent('popstate', { state: { index } }));
            await new Promise((resolve) => setTimeout(resolve, 40));
          }
        },
        { navigations: 12, round },
      );
    } else if (phase === 4) {
      // Repeated modal create/destroy.
      await page.evaluate(
        async ({ rounds, round }) => {
          for (let index = 0; index < rounds; index += 1) {
            const layer = document.createElement('div');
            for (let inner = 0; inner < 3; inner += 1) {
              const modal = document.createElement('div');
              modal.className = 'signFlowModal';
              modal.textContent = `动态登录弹窗 ${round}-${index}-${inner}`;
              layer.appendChild(modal);
            }
            document.body.appendChild(layer);
            await new Promise((resolve) => setTimeout(resolve, 120));
            layer.remove();
            await new Promise((resolve) => setTimeout(resolve, 60));
          }
        },
        { rounds: 6, round },
      );
    } else if (phase === 5) {
      // Multi-tab switching: open extra tabs, churn each, close them again.
      const extras = [];
      try {
        for (let index = 0; index < 2; index += 1) {
          const extra = await context.newPage();
          await extra.goto(`https://www.zhihu.com/question/1?tab=${round}-${index}`, {
            waitUntil: 'domcontentloaded',
          });
          extras.push(extra);
        }
        for (const extra of extras) {
          await extra.bringToFront();
          await extra.evaluate(() => {
            const feed = document.getElementById('feed');
            if (feed) {
              for (let index = 0; index < 10; index += 1) {
                const node = document.createElement('div');
                node.className = 'feed-item';
                node.textContent = `tab churn ${Date.now()}-${index}`;
                feed.appendChild(node);
              }
            }
          });
          await page.bringToFront();
          await sleep(400);
        }
      } finally {
        for (const extra of extras) {
          await extra.close().catch(() => {});
        }
      }
    } else {
      // Rule toggling: disable then re-enable the zhihu adapter, letting the
      // engine release and reacquire its ownership markers mid-soak.
      await setZhihuEnabled(false);
      await sleep(1_500);
      await setZhihuEnabled(true);
      await sleep(2_000);
    }

    if (Date.now() >= nextSampleAt) {
      await takeSample(`round-${round}-phase-${phase}`);
      nextSampleAt = Date.now() + SAMPLE_INTERVAL_MS;
    }
    // Keep phases short so sampling and the deadline stay responsive.
    const remaining = 2_000 - (Date.now() - phaseStart);
    if (remaining > 0) {
      await sleep(remaining);
    }
  }

  await takeSample('final');
  const longTasks = await page.evaluate(() => window.__longTasks ?? []);

  const heapSeries = samples
    .map((sample) => sample.heap)
    .filter((value) => typeof value === 'number');
  const heapSummary = {
    initialBytes: heapSeries[0] ?? null,
    finalBytes: heapSeries[heapSeries.length - 1] ?? null,
    deltaBytes: heapSeries.length > 1 ? heapSeries[heapSeries.length - 1] - heapSeries[0] : null,
    minBytes: heapSeries.length ? Math.min(...heapSeries) : null,
    maxBytes: heapSeries.length ? Math.max(...heapSeries) : null,
    // Without a vendor GC counter, adjacent used-size drops are the observable
    // signature of collection epochs; they are not a precise GC count.
    observedCollectionEpochs: heapSeries.filter(
      (value, index) => index > 0 && value < heapSeries[index - 1],
    ).length,
  };

  const result = {
    label,
    complete: true,
    events,
    endBuild: control ? null : buildEvidence(extensionPath),
    sampleIntervalMs: SAMPLE_INTERVAL_MS,
    longTaskSupported: await page.evaluate(() => window.__longTaskSupported),
    build,
    startedAt: new Date(startedAt).toISOString(),
    scriptSha256,
    browser: context.browser()?.version(),
    node: process.version,
    platform: process.platform,
    legacySetup: legacy,
    measuredAt: new Date().toISOString(),
    plannedMinutes: minutes,
    actualMinutes: Number(((Date.now() - startedAt) / 60_000).toFixed(2)),
    rounds: round,
    userAgent: await page.evaluate(() => navigator.userAgent),
    samples,
    longTasks: {
      count: longTasks.length,
      totalMs: longTasks.reduce((total, entry) => total + entry.duration, 0),
      maxMs: longTasks.reduce((max, entry) => Math.max(max, entry.duration), 0),
    },
    heapSummary,
    heapDeltaBytes: heapSummary.deltaBytes,
    caveat:
      '每轮采样在原始堆读数后调用 CDP 强制 GC。postGC 是回收后读数，observedCollectionEpochs 仅统计原始读数下降。TaskDuration 是主标签页任务累计耗时，不能当作整机 CPU。',
  };

  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`);
  console.info(
    `[soak] wrote ${outputPath}: rounds=${round} samples=${samples.length} longTasks=${result.longTasks.count} heapDelta=${result.heapDeltaBytes}`,
  );
} finally {
  await context.close();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
