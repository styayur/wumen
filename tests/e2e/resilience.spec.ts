import { chromium, expect, test } from '@playwright/test';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const extension = path.resolve('.output/chrome-mv3');
const html = readFileSync('tests/fixtures/social.html', 'utf8');

test('delayed multi-layer portal, SPA navigation, resize, recycling, global rollback and intentional login', async () => {
  const browser = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  try {
    const worker = browser.serviceWorkers()[0] ?? (await browser.waitForEvent('serviceworker'));
    const page = await browser.newPage();
    await page.route('**/*', async (route) => {
      if (new URL(route.request().url()).origin !== 'https://www.threads.com') return route.abort();
      await new Promise((resolve) => setTimeout(resolve, 350));
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    });
    await page.goto('https://www.threads.com/');
    const portal = page.locator('#portal'),
      post = page.locator('#post');
    await expect(portal).toBeHidden();
    await expect(page.locator('#feed')).toHaveAttribute('aria-hidden', 'false');
    await post.click({ trial: true });
    await page.mouse.move(300, 300);
    await page.mouse.wheel(0, 500);
    await expect.poll(() => page.locator('#feed').evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
    await page.setViewportSize({ width: 640, height: 710 });
    await page.evaluate(() => {
      document.documentElement.style.zoom = '115%';
      history.pushState({}, '', '/@demo/post/public');
    });
    await expect(portal).toBeHidden();
    await page.evaluate(() => {
      document.querySelector('#portal')!.remove();
    });
    await expect(page.locator('#feed')).toHaveAttribute('aria-hidden', 'true');
    await page.evaluate(() => {
      setTimeout(() => {
        document.body.insertAdjacentHTML(
          'beforeend',
          '<div id="again" class="new" role="dialog" aria-modal="true">加入 Threads <button>用 Instagram 登录</button></div>',
        );
      }, 350);
    });
    await expect(page.locator('#again')).toHaveCount(1);
    await expect(page.locator('#again')).toBeHidden();
    await page.evaluate(() => {
      document.querySelector('#again')!.innerHTML = '<button>Save draft</button>';
      document.documentElement.lang = 'ja';
    });
    await expect(page.getByText('Save draft')).toBeVisible();
    await page.evaluate(() => {
      document.querySelector('#again')!.innerHTML =
        'Threadsで共有 <button>Instagramで続行</button>';
    });
    await expect(page.locator('#again')).toBeHidden();
    const setGlobal = async (enabled: boolean) =>
      worker.evaluate(async (enabled) => {
        const api = (globalThis as any).chrome;
        await api.storage.local.set({
          'wumen.settings.v2': {
            schemaVersion: 2,
            globallyEnabled: enabled,
            sites: { instagram: { enabled: false } },
          },
        });
      }, enabled);
    await setGlobal(false);
    await expect(page.locator('#again')).toBeVisible();
    await expect(page.locator('[data-wumen-scroll]')).toHaveCount(0);
    await setGlobal(true);
    await expect(page.locator('#again')).toBeHidden();
    await page.evaluate(() => {
      document.querySelector('#again')!.remove();
    });
    await page.locator('#login').click();
    await page.evaluate(() => {
      history.pushState({}, '', '/compose');
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div role="dialog" aria-modal="true">Join Threads <button>Continue with Instagram</button></div>',
      );
    });
    await page.waitForTimeout(420);
    await expect(page.getByRole('dialog')).toBeVisible();
  } finally {
    await browser.close();
  }
});
