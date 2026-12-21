// Exercise public origins with a fully intercepted fixture. Never send form
// data or access a real account. The shipped extension runs unmodified.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium, firefox } from '@playwright/test';
import { targets } from './public-targets.mjs';
import { buildEvidence } from './build-evidence.mjs';
import { hitTest } from './hit-test.mjs';
import { bidi, freePort } from './browser-session.mjs';

const template = readFileSync(
  new URL('../tests/fixtures/interaction.html', import.meta.url),
  'utf8',
);
const names = {
  zhihu: 'signFlowModal',
  douyin: 'login-panel',
  bilibili: 'bili-mini-login',
  rednote: 'xhs-login-modal',
  xiaohongshu: 'login-container',
  weibo: 'login-popup',
};
import { browsers } from './acceptance-evidence.mjs';
const injected = 'style[data-wumen-owner]';

async function exercise(p, site, toggle, result) {
  const here = 'https://' + targets[site][0];
  const html = template.replaceAll('SURFACE', names[site] ?? 'signup-prompt');
  await p.route('**/*', (r) =>
    r.request().resourceType() === 'document'
      ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
      : r.abort(),
  );
  const errors = [];
  p.on('pageerror', () => errors.push('script'));
  p.on('crash', () => errors.push('crash'));
  p.setDefaultTimeout(4000);
  const yes = (key, condition) => {
    result[key] = condition === true;
    assert.ok(result[key], key);
  };
  await p.goto(here);
  await p.locator(injected).first().waitFor({ state: 'attached' });
  await p.waitForTimeout(400);
  yes('enabled', (await p.locator(injected).count()) === 1);
  const wheel = async () => {
    await p.mouse.move(720, 426);
    await p.mouse.wheel(0, 470);
    await p.waitForFunction(() => window.scrollY > 150);
    const delta = await p.evaluate(() => {
      const y = scrollY;
      scrollTo(0, 0);
      return y;
    });
    return delta;
  };
  result.pixels = await wheel();
  yes('wheel', result.pixels > 150);
  await p.locator('#query').fill('native');
  await p.keyboard.press('Enter');
  yes('search', (await p.locator('#result').textContent()) === 'native');
  await p.locator('#entry').focus();
  await p.keyboard.press('Enter');
  await p.locator('#field').waitFor();
  await p.keyboard.type('test');
  await p.keyboard.press('Enter');
  yes(
    'keyboardLogin',
    await p.evaluate(
      () =>
        document.activeElement?.id === 'entry' &&
        document.querySelector('#submitted').value === 'test' &&
        !document.querySelector('dialog').open,
    ),
  );
  await p.locator('#account').click();
  yes('account', (await p.locator('#account').getAttribute('data-used')) === 'yes');
  await p.locator('#detail').click();
  yes(
    'navigation',
    (await p.locator('#heading').textContent()) === 'Detail view' &&
      new URL(p.url()).searchParams.has('detail'),
  );
  await p.goBack();
  await p.waitForFunction(() => document.querySelector('#heading').textContent === 'Public story');
  await p.goForward();
  await p.waitForFunction(() => document.querySelector('#heading').textContent === 'Detail view');
  yes('history', await p.evaluate(() => location.search === '?detail=1'));
  await p.evaluate(() => {
    const slot = document.querySelector('#recycled');
    slot.replaceChildren(document.createElement('textarea'));
    slot.firstChild.focus();
  });
  await p.keyboard.type('retained');
  await p.waitForTimeout(300);
  yes(
    'recycle',
    await p.evaluate(
      () =>
        document.activeElement?.value === 'retained' &&
        document.activeElement.getClientRects().length > 0,
    ),
  );
  for (const [i, id] of ['play', 'swap'].entries()) {
    await p.locator('#' + id).click();
    await p.waitForFunction(
      (n) => {
        const v = document.querySelector('video');
        return (
          v.dataset.source === String(n) &&
          v.readyState >= 2 &&
          !v.paused &&
          v.videoWidth > 0 &&
          v.playbackRate === 1.25
        );
      },
      i + 1,
      { timeout: 8000 },
    );
    const t = await p.locator('video').evaluate((v) => v.currentTime);
    await p.waitForFunction(
      (t) => Math.abs(document.querySelector('video').currentTime - t) > 0.05,
      t,
    );
    yes(
      i ? 'swap' : 'playback',
      await p
        .locator('video')
        .evaluate((v) => v.volume === 0.35 && v.playbackRate === 1.25 && v.muted && !v.paused),
    );
  }
  await p.locator('#full').click();
  await p.waitForFunction(() => document.fullscreenElement?.id === 'player');
  await p.evaluate(() => document.exitFullscreen());
  await p.waitForFunction(() => !document.fullscreenElement);
  yes('fullscreen', await p.locator('video').evaluate((v) => !v.paused));
  await p.evaluate(() => {
    const slot = document.querySelector('#recycled');
    slot.innerHTML =
      '<section data-sitekey="offline"><button>Verification required</button></section>';
  });
  await p.waitForTimeout(500);
  assert.ok(await hitTest(p.locator('[data-sitekey] button')));
  yes(
    'restriction',
    await p
      .locator('[data-sitekey]')
      .evaluate(
        (el) =>
          !!el.getClientRects().length &&
          !el.closest('[data-wumen-hidden],[data-wumen-gate-login]'),
      ),
  );
  await p.goto(here + '?reload=1');
  await p.goBack();
  await p.locator(injected).first().waitFor({ state: 'attached' });
  yes('restore', new URL(p.url()).search === '?detail=1' && (await wheel()) > 150);
  if (toggle) {
    await toggle(site, false);
    await p.locator(injected).first().waitFor({ state: 'detached' });
    yes(
      'paused',
      (await wheel()) > 150 &&
        (await p.locator('[data-wumen-hidden],[data-wumen-copy],[data-wumen-scroll]').count()) ===
          0,
    );
    await toggle(site, true);
    await p.locator(injected).first().waitFor({ state: 'attached' });
    yes('resumed', (await wheel()) > 150 && (await p.locator(injected).count()) === 1);
  }
  result.errors = errors.length;
  assert.equal(errors.length, 0);
}
export async function runInvariants(channel, dir, out) {
  if (!browsers.includes(channel)) throw Error('Unknown browser');
  const ff = channel === 'firefox',
    port = ff ? await freePort() : null;
  const report = {
    kind: 'offline-browser-interactions',
    channel,
    ...buildEvidence(dir),
    results: [],
  };
  const ctx = await (ff ? firefox : chromium).launchPersistentContext('', {
    headless: true,
    ...(ff
      ? { args: ['--remote-debugging-port=' + port] }
      : {
          channel,
          ignoreDefaultArgs: ['--disable-extensions'],
          args: ['--enable-unsafe-extension-debugging'],
        }),
  });
  let session;
  const save = () => writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
  try {
    const browser = ctx.browser();
    report.browser = browser.version();
    session = ff ? await bidi(port) : await browser.newBrowserCDPSession();
    const addon = ff
      ? await session.send('webExtension.install', { extensionData: { type: 'path', path: dir } })
      : await session.send('Extensions.loadUnpacked', { path: dir });
    const toggle = ff
      ? null
      : async (site, enabled) => {
          const worker = ctx.serviceWorkers().find((w) => w.url().includes(addon.id));
          await worker.evaluate(
            ({ site, enabled }) =>
              globalThis.chrome.storage.local.set({
                'wumen.settings.v2': { schemaVersion: 2, sites: { [site]: { enabled } } },
              }),
            { site, enabled },
          );
        };
    for (const site of Object.keys(targets)) {
      const row = { site };
      report.results.push(row);
      const p = await ctx.newPage();
      try {
        await exercise(p, site, toggle, row);
      } catch (e) {
        row.failure = e.message.split('\n')[0];
        row.line = e.stack?.match(/interaction-invariants\.mjs:(\d+)/)?.[1];
        row.media = await p
          .locator('video')
          .evaluate((v) => ({
            error: v.error?.message,
            playing: !v.paused,
            time: v.currentTime,
            ready: v.readyState,
            rate: v.playbackRate,
            phase: v.dataset.source,
          }))
          .catch(() => null);
      } finally {
        await p.close();
        save();
      }
    }
    if (ff) await session.send('webExtension.uninstall', { extension: addon.extension });
    else await session.send('Extensions.uninstall', { id: addon.id });
    const p = await ctx.newPage();
    await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: template }));
    for (const row of report.results) {
      await p.goto('https://' + targets[row.site][0]);
      await p.waitForTimeout(350);
      await p.locator('#entry').click();
      row.uninstalled =
        (await p.locator(injected).count()) === 0 && (await p.locator('dialog').isVisible());
    }
    report.measuredAt = new Date().toISOString();
    save();
    return report;
  } finally {
    if (ff) session?.close();
    await ctx.close();
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [channel, dir, out] = process.argv.slice(2);
  const r = await runInvariants(channel, path.resolve(dir), out);
  const fails = r.results.filter((row) => row.failure || !row.uninstalled);
  console.info(channel, r.results.length - fails.length, r.results.length, fails);
  if (fails.length) process.exitCode = 1;
}
