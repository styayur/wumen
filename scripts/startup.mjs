import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const samples = [];
const [baseline, candidate] = process.argv.slice(2);
if (!baseline || !candidate) throw new Error('node scripts/startup.mjs BASELINE_DIR CANDIDATE_DIR');
for (const name of ['baseline', 'candidate', 'candidate', 'baseline']) {
  const ext = path.resolve(name === 'baseline' ? baseline : candidate);
  const b = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
  });
  try {
    await b.route('**/*', (r) =>
      r.request().url() === 'https://www.zhihu.com/question/1'
        ? r.fulfill({
            contentType: 'text/html; charset=utf-8',
            body: readFileSync('tests/fixtures/zhihu.html'),
          })
        : r.abort(),
    );
    for (let i = 0; i < 10; i++) {
      const p = await b.newPage();
      await p.addInitScript(() => {
        const o = new MutationObserver(() => {
          if (!window.firstStyle && document.querySelector('style[data-wumen-owner]'))
            window.firstStyle = performance.now();
          if (document.querySelector('[data-wumen-hidden^=w][data-wumen-hidden*=":"]')) {
            window.firstHide = performance.now();
            o.disconnect();
          }
        });
        o.observe(document, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['data-wumen-hidden'],
        });
      });
      await p.goto('https://www.zhihu.com/question/1');
      await p.waitForFunction(() => window.firstHide, {}, { timeout: 6000 });
      samples.push({
        name,
        run: i,
        ...(await p.evaluate(() => ({ style: window.firstStyle, hidden: window.firstHide }))),
      });
      await p.close();
    }
  } finally {
    await b.close();
  }
}
process.stdout.write(JSON.stringify(samples, null, 2) + '\n');
