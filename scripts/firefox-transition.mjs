// Temporary add-ons on a clean Firefox profile. A sentinel in a local fixture
// checks which content script actually ran after each same-ID replacement.
import { firefox } from '@playwright/test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { buildEvidence } from './build-evidence.mjs';
import { bidi, freePort } from './browser-session.mjs';

const [before, after, out] = process.argv.slice(2);
const port = await freePort();
const context = await firefox.launchPersistentContext('', {
  args: ['--remote-debugging-port=' + port],
});
const report = {
  channel: 'firefox',
  browser: context.browser().version(),
  build: buildEvidence(after),
  prior: buildEvidence(before),
  steps: [],
  storage: 'unobserved',
};
let session;
try {
  session = await bidi(port);
  const page = await context.newPage();
  const html =
    '<!doctype html><html lang="zh-CN"><body><article class="RichText">公开回答，公开回答，公开回答，公开回答。</article><div class="AppDownloadButton">打开知乎 App</div><div class="signFlowModal"><input type="tel"></div></body></html>';
  await page.route('**/*', (route) =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }),
  );
  let id;
  for (const [stage, dir] of [
    ['install', before],
    ['upgrade', after],
    ['rollback', before],
  ]) {
    const addon = await session.send('webExtension.install', {
      extensionData: { type: 'path', path: path.resolve(dir) },
    });
    id ??= addon.extension;
    assert.equal(id, addon.extension);
    await page.goto('https://www.zhihu.com/question/1?phase=' + stage);
    await page.locator('style[data-wumen-owner]').waitFor({ state: 'attached', timeout: 5000 });
    await page.waitForTimeout(1000);
    const step = {
      stage,
      version: buildEvidence(dir).version,
      sameId: id === addon.extension,
      credentialVisible: await page.locator('input').isVisible(),
      passiveHidden: await page.locator('.AppDownloadButton').isHidden(),
      injected: await page.locator('style[data-wumen-owner]').count(),
    };
    report.steps.push(step);
    assert.equal(step.injected, 1);
    assert.equal(step.passiveHidden, true);
    assert.equal(step.credentialVisible, stage === 'upgrade');
    if (stage === 'upgrade') {
      await page.locator('input').focus();
      await page.keyboard.press('1');
      assert.equal(await page.locator('input').inputValue(), '1');
    }
  }
  await session.send('webExtension.uninstall', { extension: id });
  await page.reload();
  await page.waitForTimeout(900);
  report.uninstalled =
    (await page.locator('.AppDownloadButton').isVisible()) &&
    (await page.locator('style[data-wumen-owner]').count()) === 0;
  assert.ok(report.uninstalled);
  report.sameId = true;
  report.status = 'PASS';
  report.rollback = 'PASS';
} catch (e) {
  report.error = e.message.split('\n')[0];
  process.exitCode = 1;
} finally {
  report.measuredAt = new Date().toISOString();
  writeFileSync(out, JSON.stringify([report], null, 2) + '\n');
  session?.close();
  await context.close();
  console.info(report);
}
