import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildEvidence } from '../build-evidence.mjs';

const [out, ...builds] = process.argv.slice(2);
if (!out || !builds.length) throw Error('paired.mjs REPORT.json BUILD_DIR ...');
const lanes = [null, ...builds.map((s) => path.resolve(s))];
const report = {
  type: 'local-zhihu-synthetic',
  startedAt: new Date().toISOString(),
  builds: lanes.map((b) => (b ? buildEvidence(b) : null)),
  samples: [],
  complete: false,
};
const save = () => writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
const fixture =
  '<!doctype html><html lang="zh-CN"><body><nav><a href="#story">登录</a></nav><article class="RichText" id="story">公开回答</article><div class="AppDownloadButton">打开知乎 App</div><section></section></body></html>';
async function measure(lane, pass) {
  const ext = lanes[lane];
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: ext ? ['--disable-extensions-except=' + ext, '--load-extension=' + ext] : [],
  });
  try {
    await ctx.route('**/*', (route) =>
      route.request().url() === 'https://www.zhihu.com/question/1'
        ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: fixture })
        : route.abort(),
    );
    for (let i = 0; i < 6; i++) {
      const p = await ctx.newPage();
      const sample = {
        lane,
        pass,
        index: i,
        time: new Date().toISOString(),
        browser: ctx.browser().version(),
      };
      const cdp = await ctx.newCDPSession(p);
      await cdp.send('Performance.enable');
      try {
        await p.addInitScript(() => {
          window.tasks = [];
          new PerformanceObserver((l) =>
            window.tasks.push(...l.getEntries().map((e) => e.duration)),
          ).observe({ type: 'longtask', buffered: true });
          const observer = new MutationObserver(() => {
            if (document.querySelector('.AppDownloadButton[data-wumen-hidden]')) {
              window.first = performance.now();
              observer.disconnect();
            }
          });
          observer.observe(document, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ['data-wumen-hidden'],
          });
        });
        await p.goto('https://www.zhihu.com/question/1');
        if (ext) await p.waitForFunction(() => window.first, undefined, { timeout: 5000 });
        await p.waitForTimeout(300);
        Object.assign(
          sample,
          await p.evaluate(async (active) => {
            const start = performance.now();
            const feed = document.querySelector('section');
            const batch = document.createDocumentFragment();
            for (let j = 0; j < 100; j++) {
              const el = document.createElement('div');
              el.textContent = 'card';
              if (j % 10 === 0) el.className = 'TopstoryItem--advertCard';
              batch.append(el);
            }
            let dynamic = null;
            const done = new Promise((resolve) => {
              const observer = new MutationObserver(() => {
                if (feed.querySelectorAll('[data-wumen-hidden]').length === 10) {
                  dynamic = performance.now() - start;
                  observer.disconnect();
                  resolve();
                }
              });
              observer.observe(feed, {
                attributes: true,
                subtree: true,
                attributeFilter: ['data-wumen-hidden'],
              });
              setTimeout(
                () => {
                  observer.disconnect();
                  resolve();
                },
                active ? 3000 : 500,
              );
            });
            feed.append(batch);
            const insertMs = performance.now() - start;
            await done;
            const remaining = 500 - (performance.now() - start);
            if (remaining > 0) await new Promise((r) => setTimeout(r, remaining));
            return {
              first: window.first ?? null,
              dynamic,
              insertMs,
              tasks: window.tasks,
              content: !!document.querySelector('#story')?.getClientRects().length,
              hidden: feed.querySelectorAll('[data-wumen-hidden]').length,
              domContentLoaded:
                performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd,
            };
          }, !!ext),
        );
        const metrics = await cdp.send('Performance.getMetrics');
        sample.metrics = Object.fromEntries(
          metrics.metrics
            .filter((m) =>
              [
                'TaskDuration',
                'JSHeapUsedSize',
                'ScriptDuration',
                'LayoutDuration',
                'Nodes',
                'JSEventListeners',
              ].includes(m.name),
            )
            .map((m) => [m.name, m.value]),
        );
        if (!sample.content || sample.hidden !== (ext ? 10 : 0))
          sample.failure = 'unexpected-page-state';
      } catch (error) {
        sample.failure = error.name;
      } finally {
        report.samples.push(sample);
        save();
        await p.close();
      }
    }
  } finally {
    await ctx.close();
  }
}
const order = lanes.map((_, i) => i);
for (const pass of [0, 1])
  for (const lane of pass ? [...order].reverse() : order) await measure(lane, pass);
report.summary = order.map((lane) => {
  const group = report.samples.filter((r) => r.lane === lane);
  const output = { lane, total: group.length, failures: group.filter((r) => r.failure).length };
  for (const k of [
    'first',
    'dynamic',
    'insertMs',
    'domContentLoaded',
    'TaskDuration',
    'JSHeapUsedSize',
  ]) {
    const series = group
      .map((r) => r[k] ?? r.metrics?.[k])
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    const q = (p) => series[Math.ceil(series.length * p) - 1] ?? null;
    output[k] = { n: series.length, p50: q(0.5), p95: q(0.95) };
  }
  output.longTasks = group.flatMap((r) => r.tasks ?? []).length;
  return output;
});
report.complete = true;
save();
console.info(JSON.stringify(report.summary));
if (report.summary.some((s) => s.failures)) process.exitCode = 1;
