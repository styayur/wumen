// Temporary add-ons on a clean Firefox profile. A sentinel in a local fixture
// checks which content script actually ran after each same-ID replacement.
import { firefox } from '@playwright/test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { buildEvidence } from './build-evidence.mjs';
import { bidi, freePort, firefoxSettings, publicFirefox080 } from './browser-session.mjs';

const [before, after, out] = process.argv.slice(2);
const manifest = JSON.parse(readFileSync(path.join(before, 'manifest.json')));
const id = manifest.browser_specific_settings.gecko.id;
const player = readFileSync(
  new URL('../tests/fixtures/douyin-player.html', import.meta.url),
  'utf8',
);
mkdirSync('.cache', { recursive: true });
const root = mkdtempSync(path.resolve('.cache/firefox-storage-'));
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
  storage: {},
};
let session;
async function install(dir) {
  const addon = await session.send('webExtension.install', {
    extensionData: { type: 'path', path: path.resolve(dir) },
  });
  assert.equal(addon.extension, id);
  return addon;
}
// Only the empty temporary profile sees the seed and readback add-ons.
// Preserve host grants across every replacement, or permission reconciliation
// can legitimately disable a previously enabled site.
async function storageFixture(stage) {
  const dir = path.join(root, stage);
  mkdirSync(dir);
  const url = 'https://www.zhihu.com/wumen-storage-fixture';
  writeFileSync(
    path.join(dir, 'manifest.json'),
    JSON.stringify({
      name: 'Wumen offline settings fixture',
      manifest_version: 3,
      version: '0.0.1',
      permissions: ['storage'],
      host_permissions: manifest.host_permissions,
      browser_specific_settings: manifest.browser_specific_settings,
      content_scripts: [{ matches: [url], js: ['fixture.js'] }],
    }),
  );
  const source = `(async () => {
    const key = 'wumen.settings.v2';
    if (${stage === 'seed'}) await browser.storage.local.set({[key]: ${JSON.stringify(firefoxSettings)}});
    const data = (await browser.storage.local.get(key))[key];
    document.getElementById('output').textContent = JSON.stringify(data ?? null);
  })();`;
  writeFileSync(path.join(dir, 'fixture.js'), source);
  await install(dir);
  const p = await context.newPage();
  try {
    await p.route('**/*', (r) =>
      r.fulfill({ contentType: 'text/html', body: '<!doctype html><pre id="output"></pre>' }),
    );
    await p.goto(url);
    await p.waitForFunction(() => !!document.getElementById('output').textContent, undefined, {
      timeout: 6000,
    });
    report.storage[stage] = JSON.parse(await p.locator('#output').textContent());
    assert.deepEqual(report.storage[stage], firefoxSettings);
  } finally {
    await p.close();
  }
}
try {
  session = await bidi(port);
  await context.route('**/*', (r) => r.abort());
  await storageFixture('seed');
  const page = await context.newPage();
  const html =
    '<!doctype html><html lang="zh-CN"><body><article class="RichText">公开回答，公开回答，公开回答，公开回答。</article><div class="AppDownloadButton">打开知乎 App</div><div class="signFlowModal"><input type="tel"></div></body></html>';
  await page.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body:
        new URL(route.request().url()).pathname === '/user/demo'
          ? '<!doctype html><section data-e2e="user-post-list"><a href="/video/1">public work</a><div class="login-panel" data-e2e="pagination">登录后加载更多</div></section>'
          : new URL(route.request().url()).hostname === 'www.douyin.com'
            ? player
            : html,
    }),
  );
  for (const [stage, dir] of [
    ['install', before],
    ['upgrade', after],
    ['rollback', before],
  ]) {
    const addon = await install(dir);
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
    // 0.8 already protected credentials. Check a *different* native
    // sentinel to prove the new content script ran, including on rollback.
    const previousIs080 =
      report.prior.version === '0.8.0' && report.prior.buildSha256 === publicFirefox080;
    assert.equal(step.credentialVisible, stage === 'upgrade' || previousIs080);
    if (stage === 'upgrade') {
      await page.locator('input').focus();
      await page.keyboard.press('1');
      assert.equal(await page.locator('input').inputValue(), '1');
    }
    if (previousIs080) {
      await page.goto('https://www.douyin.com/user/demo');
      await page.locator('style[data-wumen-owner]').waitFor({ state: 'attached', timeout: 5000 });
      await page.waitForTimeout(1000);
      step.paginationVisible = await page.locator('[data-e2e="pagination"]').isVisible();
      assert.equal(step.paginationVisible, stage === 'upgrade');
    }
    await page.goto('https://www.bilibili.com/');
    await page.waitForTimeout(900);
    step.paused =
      (await page.locator('style[data-wumen-owner]').count()) === 0 &&
      (await page.locator('input').isVisible());
    assert.ok(step.paused);
    await page.goto('https://www.douyin.com/jingxuan?modal_id=123');
    await page.locator('style[data-wumen-owner]').waitFor({ state: 'attached', timeout: 5000 });
    await page.waitForTimeout(1200);
    step.immersive = await page.locator('#immersive').getAttribute('aria-checked');
    step.danmaku = await page.locator('#danmaku').getAttribute('aria-checked');
    assert.equal(step.immersive, 'false');
    assert.equal(step.danmaku, 'true');
  }
  await storageFixture('readback');
  await install(after);
  await page.goto('https://www.zhihu.com/question/1?phase=uninstall');
  await page.locator('style[data-wumen-owner]').waitFor({ state: 'attached', timeout: 5000 });
  await page.locator('.AppDownloadButton').waitFor({ state: 'hidden', timeout: 5000 });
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
