import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

function readArg(name, fallback) {
  const prefix = `--${name}=`;
  const value = process.argv.find((argument) => argument.startsWith(prefix));
  return value ? value.slice(prefix.length) : fallback;
}

const extensionArg = readArg('extension');
const extensionPath = extensionArg ? path.resolve(extensionArg) : '';
const label = readArg('label');
const outputPath = readArg('out');

if (!extensionArg || !label || !outputPath) {
  console.error('usage: node scripts/perf-stress.mjs --extension=DIR --label=NAME --out=FILE');
  process.exit(1);
}

const FIXTURE = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>Wumen performance fixture</title></head>
<body>
  <div class="Modal-backdrop"></div>
  <div class="signFlowModal" id="login-modal"><div class="signFlow">登录知乎</div></div>
  <div class="AppDownloadButton" id="app-download">打开知乎 App</div>
  <div data-ad="true" id="ad-base">广告位</div>
  <article class="RichText" id="answer"><h2>性能测试正文</h2><p>用于压力观测的正文内容。</p></article>
  <div id="feed"></div>
  <div id="video-host"></div>
</body></html>`;

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  locale: 'zh-CN',
  args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
});

const worker =
  context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 20_000 }));

await context.route('**/*', async (route) => {
  const url = new URL(route.request().url());
  if (url.origin === 'https://www.zhihu.com') {
    await route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: FIXTURE,
    });
    return;
  }
  await route.abort();
});

const page = await context.newPage();
await page.addInitScript(() => {
  window.__longTasks = [];
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__longTasks.push({ start: entry.startTime, duration: entry.duration });
      }
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    // Long-task observation is not available in every Chromium build.
  }
  window.__perfWait = async (predicate, timeout = 10_000) => {
    const deadline = performance.now() + timeout;
    while (performance.now() < deadline) {
      if (predicate()) {
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return false;
  };
});

const cdp = await context.newCDPSession(page);
await cdp.send('Performance.enable');

function metricsOf(result) {
  return Object.fromEntries((result.metrics ?? []).map((metric) => [metric.name, metric.value]));
}

async function snapshot() {
  return metricsOf(await cdp.send('Performance.getMetrics'));
}

try {
  await page.goto('https://www.zhihu.com/question/1', { waitUntil: 'domcontentloaded' });
  const injected = await page.evaluate(() =>
    window.__perfWait(
      () => document.querySelector('#login-modal')?.getAttribute('data-wumen-hidden') !== null,
      15_000,
    ),
  );
  if (!injected) {
    throw new Error('Wumen did not inject on the performance fixture');
  }

  const before = await snapshot();
  const trend = [{ phase: 'baseline', ...before }];
  const scenarios = [];

  scenarios.push(
    await page.evaluate(async () => {
      const feed = document.getElementById('feed');
      const start = performance.now();
      for (let batch = 0; batch < 30; batch += 1) {
        const fragment = document.createDocumentFragment();
        for (let index = 0; index < 20; index += 1) {
          const node = document.createElement('div');
          node.className = 'feed-item';
          node.textContent = `item ${batch}-${index}`;
          fragment.appendChild(node);
        }
        if (batch < 3) {
          const ad = document.createElement('div');
          ad.dataset.ad = 'true';
          ad.id = `perf-ad-${batch}`;
          ad.textContent = '插入广告';
          fragment.appendChild(ad);
        }
        feed.appendChild(fragment);
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const settled = await window.__perfWait(
        () =>
          [0, 1, 2].every(
            (index) =>
              document.getElementById(`perf-ad-${index}`)?.getAttribute('data-wumen-hidden') !==
              null,
          ),
        10_000,
      );
      return { name: 'continuous-insert', ms: performance.now() - start, settled, nodes: 603 };
    }),
  );
  trend.push({ phase: 'continuous-insert', ...(await snapshot()) });

  scenarios.push(
    await page.evaluate(async () => {
      const rows = [];
      for (let index = 0; index < 10; index += 1) {
        const node = document.createElement('div');
        node.className = 'TopstoryItem--advertCard';
        node.id = `reused-${index}`;
        node.textContent = '复用广告卡片';
        document.getElementById('feed')?.appendChild(node);
        rows.push(node);
      }
      const start = performance.now();
      for (let cycle = 0; cycle < 21; cycle += 1) {
        for (const [index, row] of rows.entries()) {
          row.className = cycle % 2 === 0 ? 'normal-row' : 'TopstoryItem--advertCard';
          row.id = `reused-${index}-${cycle % 2}`;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const restored = await window.__perfWait(
        () => rows.every((row) => row.getAttribute('data-wumen-hidden') === null),
        5_000,
      );
      for (const [index, row] of rows.entries()) {
        row.className = 'TopstoryItem--advertCard';
        row.id = `reused-final-${index}`;
      }
      const settled = await window.__perfWait(
        () => rows.every((row) => row.getAttribute('data-wumen-hidden') !== null),
        10_000,
      );
      return {
        name: 'virtual-list-reuse',
        ms: performance.now() - start,
        settled,
        intermediateRestored: restored,
        rows: rows.length,
      };
    }),
  );
  trend.push({ phase: 'virtual-list-reuse', ...(await snapshot()) });

  scenarios.push(
    await page.evaluate(async () => {
      const card = document.createElement('div');
      card.className = 'TopstoryItem--advertCard';
      card.id = 'attr-card';
      card.textContent = '属性变化广告';
      document.getElementById('feed')?.appendChild(card);
      const start = performance.now();
      for (let cycle = 0; cycle < 20; cycle += 1) {
        card.className = cycle % 2 === 0 ? 'normal-row' : 'TopstoryItem--advertCard';
        await new Promise((resolve) => setTimeout(resolve, 140));
      }
      card.className = 'TopstoryItem--advertCard';
      const settled = await window.__perfWait(
        () => card.getAttribute('data-wumen-hidden') !== null,
        5_000,
      );
      return { name: 'attribute-change', ms: performance.now() - start, settled, cycles: 20 };
    }),
  );
  trend.push({ phase: 'attribute-change', ...(await snapshot()) });

  scenarios.push(
    await page.evaluate(async () => {
      const start = performance.now();
      for (let index = 0; index < 30; index += 1) {
        history.pushState({ index }, '', `/question/1?spa=${index}`);
        window.dispatchEvent(new PopStateEvent('popstate', { state: { index } }));
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await new Promise((resolve) => setTimeout(resolve, 1_300));
      return { name: 'spa-navigation', ms: performance.now() - start, navigations: 30 };
    }),
  );
  trend.push({ phase: 'spa-navigation', ...(await snapshot()) });

  scenarios.push(
    await page.evaluate(async () => {
      const start = performance.now();
      let settled = true;
      for (let round = 0; round < 10; round += 1) {
        const layer = document.createElement('div');
        for (let index = 0; index < 3; index += 1) {
          const modal = document.createElement('div');
          modal.className = 'signFlowModal';
          modal.textContent = '动态登录弹窗';
          layer.appendChild(modal);
        }
        document.body.appendChild(layer);
        const hidden = await window.__perfWait(
          () =>
            Array.from(layer.children).every(
              (node) => node.getAttribute('data-wumen-hidden') !== null,
            ),
          5_000,
        );
        settled = settled && hidden;
        layer.remove();
        await new Promise((resolve) => setTimeout(resolve, 160));
      }
      return { name: 'dynamic-modals', ms: performance.now() - start, settled, rounds: 10 };
    }),
  );
  trend.push({ phase: 'dynamic-modals', ...(await snapshot()) });

  scenarios.push(
    await page.evaluate(async () => {
      const host = document.getElementById('video-host');
      const start = performance.now();
      if (host) {
        host.innerHTML =
          '<div id="perf-player"><video id="perf-video"></video><div id="perf-danmaku"></div></div>';
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
      const untouched =
        document.getElementById('perf-player')?.getAttribute('data-wumen-hidden') === null &&
        document.getElementById('perf-video')?.getAttribute('data-wumen-hidden') === null &&
        document.getElementById('perf-danmaku')?.getAttribute('data-wumen-hidden') === null;
      return { name: 'video-preservation', ms: performance.now() - start, untouched };
    }),
  );
  trend.push({ phase: 'video-preservation', ...(await snapshot()) });

  const after = await snapshot();
  const longTasks = await page.evaluate(() => window.__longTasks ?? []);

  let diagnostics = null;
  try {
    diagnostics = await worker.evaluate(async (fixtureUrl) => {
      const api = globalThis.chrome;
      const tabs = await api.tabs.query({});
      const tab = tabs.find((candidate) => candidate.url === fixtureUrl);
      if (typeof tab?.id !== 'number') {
        return null;
      }
      return api.tabs.sendMessage(tab.id, { type: 'wumen:get-diagnostics' });
    }, page.url());
  } catch {
    diagnostics = null;
  }

  const delta = {};
  for (const key of Object.keys(after)) {
    if (typeof after[key] === 'number' && typeof before[key] === 'number') {
      delta[key] = after[key] - before[key];
    }
  }

  const result = {
    label,
    extensionPath,
    measuredAt: new Date().toISOString(),
    userAgent: await page.evaluate(() => navigator.userAgent),
    scenarios,
    longTasks: {
      count: longTasks.length,
      totalMs: longTasks.reduce((total, entry) => total + entry.duration, 0),
      maxMs: longTasks.reduce((max, entry) => Math.max(max, entry.duration), 0),
    },
    cdp: { before, after, delta, trend },
    diagnostics: diagnostics?.diagnostics ?? null,
  };

  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`);
  console.info(`wrote ${outputPath}`);
} finally {
  await context.close();
}
