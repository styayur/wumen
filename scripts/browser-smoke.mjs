// Temporary profiles. Only an explicit PUBLIC_ENTRIES output directory opts
// in to a separate public entry check before the offline install/uninstall test.
import { layout, publicEntries } from './browser-compat.mjs';
import { chromium, firefox } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import assert from 'node:assert/strict';

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
async function bidi(port) {
  const ws = new WebSocket('ws://127.0.0.1:' + port + '/session');
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(Error('Firefox BiDi unavailable'));
  });
  let id = 0;
  function send(method, params) {
    return new Promise((resolve, reject) => {
      const current = ++id;
      const timer = setTimeout(() => reject(Error(method + ' timeout')), 8000);
      ws.onmessage = (e) => {
        const data = JSON.parse(e.data);
        if (data.id !== current) return;
        clearTimeout(timer);
        if (data.error) reject(Error(data.message));
        else resolve(data.result);
      };
      ws.send(JSON.stringify({ id: current, method, params }));
    });
  }
  await send('session.new', { capabilities: { alwaysMatch: {} } });
  return { send, close: () => ws.close() };
}

for (const channel of process.argv.slice(2)) {
  if (!['chromium', 'chrome', 'msedge', 'firefox'].includes(channel))
    throw Error('Unknown browser');
  const out = process.env.PUBLIC_ENTRIES;
  const ff = channel === 'firefox';
  const port = ff ? await freePort() : null;
  const dir = path.resolve(
    ff
      ? process.env.FIREFOX_EXTENSION || '.output/firefox-mv3'
      : process.env.EXTENSION || '.output/chrome-mv3',
  );
  const result = { channel };
  let context, session;
  try {
    context = await (ff ? firefox : chromium).launchPersistentContext('', {
      headless: true,
      ...(out ? layout() : {}),
      ...(ff
        ? { args: ['--remote-debugging-port=' + port] }
        : {
            channel,
            ignoreDefaultArgs: ['--disable-extensions'],
            args: ['--enable-unsafe-extension-debugging'],
          }),
    });
    result.version = context.browser().version();
    let uninstall;
    if (ff) {
      session = await bidi(port);
      const addon = await session.send('webExtension.install', {
        extensionData: { type: 'path', path: dir },
      });
      uninstall = () => session.send('webExtension.uninstall', { extension: addon.extension });
    } else {
      const cdp = await context.browser().newBrowserCDPSession();
      const addon = await cdp.send('Extensions.loadUnpacked', { path: dir });
      await context
        .waitForEvent('serviceworker', {
          predicate: (w) => w.url().includes(addon.id),
          timeout: 4500,
        })
        .catch(() => {});
      result.background = context.serviceWorkers().some((w) => w.url().includes(addon.id));
      uninstall = () => cdp.send('Extensions.uninstall', { id: addon.id });
    }
    result.install = ff || result.background;
    if (out && result.install) await publicEntries(context, channel, dir, out);
    const page = await context.newPage();
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === 'https://www.threads.com'
        ? route.fulfill({
            contentType: 'text/html',
            body: readFileSync('tests/fixtures/social.html'),
          })
        : route.abort(),
    );
    await page.goto('https://www.threads.com/');
    await page.waitForTimeout(1450);
    result.hidden = await page.locator('#portal').isHidden();
    result.ready = (await page.locator('#feed').getAttribute('aria-hidden')) === 'false';
    if (result.hidden) await page.locator('#post').click({ trial: true, timeout: 3000 });
    result.linkHit = !!result.hidden;
    await uninstall();
    await page.reload();
    await page.waitForTimeout(950);
    result.removed =
      (await page.locator('#portal').isVisible()) &&
      !(await page.locator('[data-wumen-hidden]').count());
    assert.ok(result.install && result.hidden && result.ready && result.removed);
  } catch (error) {
    result.failure = error.message.split('\n')[0];
    process.exitCode = 1;
  } finally {
    session?.close();
    await context?.close();
    console.info(JSON.stringify(result));
  }
}
