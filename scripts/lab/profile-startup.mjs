// Profiling only. CDP sampling incurs overhead. Do not use these as release timings.
import { chromium } from '@playwright/test';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildEvidence } from '../build-evidence.mjs';
const [out, ...dirs] = process.argv.slice(2);
if (!out || !dirs.length || existsSync(out))
  throw Error('profile-startup.mjs NEW_REPORT.json BUILD_DIR ...');
const builds = dirs.map((dir) => path.resolve(dir));
const cpuRate = Number(process.env.WUMEN_PROFILE_CPU_RATE ?? 1);
if (!Number.isFinite(cpuRate) || cpuRate < 1 || cpuRate > 4) throw Error('CPU rate must be 1 to 4');
const report = {
  type: 'local-zhihu-cdp-profile',
  cpuRate,
  startedAt: new Date().toISOString(),
  builds: builds.map(buildEvidence),
  samples: [],
};
const url = 'https://www.zhihu.com/question/1';
const fixture =
  '<!doctype html><html lang="zh-CN"><body><nav><a href="#story">登录</a></nav><article class="RichText" id="story">公开回答</article><div class="AppDownloadButton">打开知乎 App</div><section></section></body></html>';
function histogram(profile) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n.callFrame]));
  const hits = {};
  for (const id of profile.samples) {
    const f = nodes.get(id);
    const key = f.url.includes('/content-scripts/wumen.js')
      ? [f.functionName || '(anonymous)', f.lineNumber, f.columnNumber].join('@')
      : f.functionName === '(idle)'
        ? 'idle'
        : 'other';
    hits[key] = (hits[key] ?? 0) + 1;
  }
  return hits;
}
async function profile(lane, pass) {
  const ext = builds[lane];
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
  });
  try {
    await ctx.route('**/*', (r) =>
      r.request().url() === url
        ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: fixture })
        : r.abort(),
    );
    for (let i = 0; i < 6; i++) {
      const page = await ctx.newPage();
      const row = {
        lane,
        pass,
        index: i,
        at: new Date().toISOString(),
        browser: ctx.browser().version(),
      };
      try {
        const cdp = await ctx.newCDPSession(page);
        if (cpuRate > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
        await cdp.send('Performance.enable');
        await cdp.send('Profiler.enable');
        await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
        await page.addInitScript(() => {
          const observer = new MutationObserver(() => {
            if (document.querySelector('.AppDownloadButton[data-wumen-hidden]')) {
              window.first = performance.now();
              observer.disconnect();
            }
          });
          observer.observe(document, {
            childList: true,
            attributes: true,
            attributeFilter: ['data-wumen-hidden'],
            subtree: true,
          });
        });
        await cdp.send('Profiler.start');
        await page.goto(url);
        await page.waitForFunction(() => window.first, undefined, { timeout: 5000 });
        const { metrics } = await cdp.send('Performance.getMetrics');
        const { profile } = await cdp.send('Profiler.stop');
        row.hits = histogram(profile);
        Object.assign(
          row,
          await page.evaluate(() => {
            const n = performance.getEntriesByType('navigation')[0];
            const { responseStart, responseEnd, domInteractive, domContentLoadedEventEnd } = n;
            return {
              responseStart,
              responseEnd,
              domInteractive,
              dcl: domContentLoadedEventEnd,
              first: window.first,
              content: Boolean(document.querySelector('#story').getClientRects().length),
            };
          }),
        );
        row.metrics = Object.fromEntries(
          metrics
            .filter((m) =>
              /^(TaskDuration|ScriptDuration|LayoutDuration|RecalcStyleDuration|LayoutCount|RecalcStyleCount|JSHeapUsedSize|Nodes)$/.test(
                m.name,
              ),
            )
            .map((m) => [m.name, m.value]),
        );
        if (!row.content) row.failure = 'missing-content';
      } catch (error) {
        row.failure = error.name;
      } finally {
        report.samples.push(row);
        await page.close();
        writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
      }
    }
  } finally {
    await ctx.close();
  }
}
const order = builds.map((_, i) => i);
for (const pass of [0, 1])
  for (const lane of pass ? [...order].reverse() : order) await profile(lane, pass);
report.endBuilds = builds.map(buildEvidence);
report.complete =
  JSON.stringify(report.endBuilds) === JSON.stringify(report.builds) &&
  !report.samples.some((s) => s.failure);
writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
if (!report.complete) process.exitCode = 1;
