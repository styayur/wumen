// Same unpacked extension path and browser profile across restarts. Only the
// copies under this run's temporary directory are changed. No cache clearing.
import { buildEvidence } from './build-evidence.mjs';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { chromium } from '@playwright/test';
const { values } = parseArgs({
  options: {
    previous: { type: 'string', multiple: true },
    candidate: { type: 'string' },
    out: { type: 'string' },
    channel: { type: 'string', default: 'chromium' },
  },
});
if (!values.previous?.length || !values.candidate || !values.out)
  throw new Error('Use --previous=DIR [--previous=DIR] --candidate=DIR --out=PATH');
const parent = path.resolve('.cache');
mkdirSync(parent, { recursive: true });
const rows = [];
const key = 'wumen.settings.v2';
const seed = {
  schemaVersion: 2,
  sites: {
    zhihu: { enabled: false, features: { copy: false } },
    douyin: { enabled: true, features: { player: false } },
  },
};
for (const previous of values.previous) {
  const tmp = mkdtempSync(path.join(parent, 'upgrade-v2-'));
  const profile = path.join(tmp, 'profile'),
    ext = path.join(tmp, 'unpacked');
  const launch = async () => {
    const context = await chromium.launchPersistentContext(profile, {
      channel: values.channel,
      ignoreDefaultArgs: ['--disable-extensions'],
      args: ['--enable-unsafe-extension-debugging'],
    });
    const cdp = await context.browser().newBrowserCDPSession();
    const addon = await cdp.send('Extensions.loadUnpacked', { path: ext });
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent('serviceworker', { timeout: 15000 }));
    const details = await worker.evaluate(() => ({
      id: globalThis.chrome.runtime.id,
      version: globalThis.chrome.runtime.getManifest().version,
      patterns: globalThis.chrome.runtime.getManifest().host_permissions,
    }));
    assert.equal(details.id, addon.id);
    return { context, worker, details, cdp };
  };
  cpSync(previous, ext, { recursive: true });
  const old = await launch();
  try {
    await old.worker.evaluate(
      async ({ key, seed }) => globalThis.chrome.storage.local.set({ [key]: seed }),
      {
        key,
        seed,
      },
    );
    assert.deepEqual(
      await old.worker.evaluate(
        async (key) => (await globalThis.chrome.storage.local.get(key))[key],
        key,
      ),
      seed,
    );
  } finally {
    await old.context.close();
  }
  renameSync(ext, path.join(tmp, 'previous'));
  cpSync(values.candidate, ext, { recursive: true });
  const next = await launch();
  try {
    assert.equal(old.details.id, next.details.id);
    const candidateManifest = JSON.parse(
      readFileSync(path.join(values.candidate, 'manifest.json'), 'utf8'),
    );
    assert.equal(next.details.version, candidateManifest.version);
    assert.deepEqual(next.details.patterns.sort(), candidateManifest.host_permissions.sort());
    assert.ok(old.details.patterns.every((origin) => next.details.patterns.includes(origin)));
    const html = readFileSync(
      new URL('../tests/fixtures/douyin-player.html', import.meta.url),
      'utf8',
    );
    await next.context.route('**/*', (r) =>
      new URL(r.request().url()).origin === 'https://www.douyin.com'
        ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
        : r.abort(),
    );
    const page = await next.context.newPage();
    await page.goto('https://www.douyin.com/jingxuan?modal_id=123');
    await page.waitForTimeout(900);
    const state = await next.worker.evaluate(async (key) => {
      const t = (await globalThis.chrome.tabs.query({})).find((t) =>
        t.url?.startsWith('https://www.douyin.com/'),
      );
      const d = (await globalThis.chrome.tabs.sendMessage(t.id, { type: 'wumen:get-diagnostics' }))
        .diagnostics;
      const s = (await globalThis.chrome.storage.local.get(key))[key];
      return {
        paused: s.sites.zhihu.enabled === false,
        copy: s.sites.zhihu.features.copy,
        player: d.player?.enabled,
        running: d.running,
        errors: d.errors.length,
      };
    }, key);
    assert.deepEqual(state, { paused: true, copy: false, player: false, running: true, errors: 0 });
    assert.equal(await page.locator('#immersive').getAttribute('aria-checked'), 'false');
    assert.equal(await page.locator('#danmaku').getAttribute('aria-checked'), 'true');
    rows.push({
      browser: next.context.browser().version(),
      channel: values.channel,
      build: buildEvidence(values.candidate),
      prior: buildEvidence(previous),
      from: old.details.version,
      to: next.details.version,
      sameId: true,
      addedOrigins: next.details.patterns.filter(
        (origin) => !old.details.patterns.includes(origin),
      ),
      ...state,
      status: 'PASS',
    });
  } finally {
    await next.context.close();
  }
  renameSync(ext, path.join(tmp, 'candidate'));
  renameSync(path.join(tmp, 'previous'), ext);
  const rollback = await launch();
  try {
    assert.deepEqual(rollback.details, old.details);
    assert.deepEqual(
      await rollback.worker.evaluate(
        async (key) => (await globalThis.chrome.storage.local.get(key))[key],
        key,
      ),
      seed,
    );
    rows.at(-1).rollback = 'PASS';
    await rollback.cdp.send('Extensions.uninstall', { id: old.details.id });
    const p = await rollback.context.newPage();
    await p.route('**/*', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<div class="signFlowModal">登录</div><article class="RichText">Public</article>',
      }),
    );
    await p.goto('https://www.zhihu.com/question/1');
    await p.waitForTimeout(800);
    assert.equal(await p.locator('style[data-wumen-owner]').count(), 0);
    rows.at(-1).uninstalled = true;
    rows.at(-1).measuredAt = new Date().toISOString();
  } finally {
    await rollback.context.close();
  }
}
writeFileSync(values.out, JSON.stringify(rows, null, 2) + '\n');
console.info(rows);
