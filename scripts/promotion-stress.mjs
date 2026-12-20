// Synthetic, offline workload. Take measurements only at identical idle DOM states.
import { chromium } from '@playwright/test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { scriptHash } from './release-readiness.mjs';
const extension = path.resolve(process.argv[2] || '.output/chrome-mv3');
const baseline = process.argv.includes('--baseline');
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
});
try {
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
  await context.route('**/*', (r) =>
    r.request().url() === 'https://www.threads.com/'
      ? r.fulfill({
          contentType: 'text/html',
          body: readFileSync('tests/fixtures/threads-sidebar.html'),
        })
      : r.abort(),
  );
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  await page.goto('https://www.threads.com/');
  await page.waitForTimeout(720);
  const read = () =>
    worker.evaluate(async () => {
      const tab = (await globalThis.chrome.tabs.query({})).find((t) =>
        t.url?.startsWith('https://www.threads.com/'),
      );
      const d = (
        await globalThis.chrome.tabs.sendMessage(tab.id, { type: 'wumen:get-diagnostics' })
      ).diagnostics;
      const { ledgerEntries, eventListeners, mutationObservers, pageContexts, pendingTasks } =
        d.resourceCounters;
      return {
        ledgerEntries,
        eventListeners,
        mutationObservers,
        pageContexts,
        pendingTasks,
        errors: d.errors.length,
        callbacks: d.corePerformance.observation.callbacks,
        runs: d.applyCount,
      };
    });
  const samples = [];
  for (let i = 1; i <= 60; i++) {
    await page.evaluate((i) => {
      if (i % 3 === 0) history.pushState({}, '', '/@test/post/' + i);
      const slot = document.querySelector('#pitch');
      slot.replaceWith(slot.cloneNode(true));
      const list = document.createElement('div');
      list.id = 'cards';
      list.innerHTML =
        '<section data-promoted="app">Better on the app <button>Get the app</button></section><aside>Community rules</aside>'.repeat(
          16,
        );
      document.body.append(list);
    }, i);
    await page.waitForTimeout(380);
    const active = await page.evaluate(() => [
      document.querySelectorAll('#cards [data-wumen-hidden]').length,
      !document.querySelector('#title').getClientRects().length,
    ]);
    if (!baseline) assert.deepEqual(active, [16, true]);
    await page.evaluate(() => document.querySelector('#cards').remove());
    await page.waitForTimeout(320);
    if (i % 10) continue;
    const idle = await page.evaluate(() => [
      document.querySelectorAll('[data-wumen-static]').length,
      document.querySelector('#right').getBoundingClientRect().width,
    ]);
    assert.deepEqual(idle, baseline ? [0, 337] : [4, 0]);
    const runtime = await read();
    assert.equal(runtime.errors, 0);
    assert.ok(runtime.mutationObservers <= 1);
    if (samples.length) {
      for (const key of ['ledgerEntries', 'mutationObservers', 'pageContexts', 'eventListeners'])
        assert.equal(runtime[key], samples[0].runtime[key], key);
    }
    await cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    const dom = await cdp.send('Memory.getDOMCounters');
    const metrics = (await cdp.send('Performance.getMetrics')).metrics;
    samples.push({
      cycle: i,
      usedSize,
      dom,
      runtime,
      scriptSeconds: metrics.find((m) => m.name === 'ScriptDuration').value,
    });
  }
  console.info(JSON.stringify({ baseline, hash: scriptHash(extension), samples }, null, 2));
} finally {
  await context.close();
}
