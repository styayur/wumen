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

test('P0 static Threads card collapses its column, survives routing and preserves original login and legal links', async () => {
  const browser = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 820 },
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  try {
    const worker = browser.serviceWorkers()[0] ?? (await browser.waitForEvent('serviceworker'));
    const toggle = async (enabled: boolean) =>
      worker.evaluate(async (enabled) => {
        await (globalThis as any).chrome.storage.local.set({
          'wumen.settings.v2': { schemaVersion: 2, sites: { threads: { enabled } } },
        });
      }, enabled);
    const page = await browser.newPage();
    const body = readFileSync('tests/fixtures/threads-sidebar.html', 'utf8');
    await page.route('**/*', (r) =>
      new URL(r.request().url()).hostname === 'www.threads.com'
        ? r.fulfill({ body, contentType: 'text/html' })
        : r.abort(),
    );
    await toggle(false);
    await page.goto('https://www.threads.com/');
    const title = page.locator('#title'),
      account = page.locator('#account');
    const layout = () =>
      page.evaluate(() => {
        const r = document.querySelector('#posts')!.getBoundingClientRect();
        return [
          document.querySelector('#right')!.getBoundingClientRect().width,
          r.width,
          Math.round(r.left + r.width / 2 - innerWidth / 2),
          document.documentElement.scrollWidth - innerWidth,
        ];
      });
    const original = await layout();
    expect(original[0]).toBe(337);
    await expect(title).toBeVisible();
    await toggle(true);
    await expect(title).toBeHidden();
    await expect.poll(layout).toEqual([0, 640, 0, 0]);
    await page.locator('footer a').click({ trial: true });
    await account.click({ trial: true });
    // An unknown title still matches generic invitation copy. Neither that
    // rule nor a fresh scan may consume the independent account link.
    await title.evaluate((el) => (el.textContent = 'Log in or sign up for Threads today'));
    await expect.poll(layout).toEqual(original);
    await expect(title).toBeVisible();
    await account.click({ trial: true });
    await toggle(false);
    await toggle(true);
    await page.waitForTimeout(600);
    await expect(title).toBeVisible();
    await account.click({ trial: true });
    await title.evaluate((el) => (el.textContent = 'Log in or sign up for Threads'));
    await expect.poll(layout).toEqual([0, 640, 0, 0]);
    await account.click({ trial: true });
    await expect(page.locator('nav a').first()).toBeVisible();
    await expect(page.locator('article')).toBeVisible();
    await expect(page.locator('[data-wumen-scroll]')).toHaveCount(0);
    await page.setViewportSize({ width: 580, height: 760 });
    await expect(page.locator('#mobile')).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 820 });
    await expect.poll(layout).toEqual([0, 640, 0, 0]);
    await page.evaluate(() => {
      const slot = document.querySelector('#pitch')!;
      slot.className = 'random-' + Math.random();
      slot.querySelector('#title')!.textContent = '登录或注册 Threads';
      slot.querySelector('[role=button]')!.innerHTML =
        '<svg><title>Instagram</title></svg>用 Instagram 登录';
      document.querySelector('#item')!.addEventListener('click', (e) => {
        e.preventDefault();
        history.pushState({}, '', '/@test/post/abc');
        slot.replaceWith(slot.cloneNode(true));
      });
    });
    await page.locator('#item').click();
    await expect(page).toHaveURL(/post\/abc$/);
    await expect(title).toBeHidden();
    await expect.poll(layout).toEqual([0, 640, 0, 0]);
    await page.evaluate(() =>
      document
        .querySelector('#right')!
        .insertAdjacentHTML('beforeend', '<nav id="related"><a href="/more">Related</a></nav>'),
    );
    await expect(page.locator('#related')).toBeVisible();
    await expect.poll(layout).toEqual(original);
    await page.evaluate(() => document.querySelector('#related')!.remove());
    await expect.poll(layout).toEqual([0, 640, 0, 0]);
    await toggle(false);
    await expect(title).toBeVisible();
    await expect.poll(layout).toEqual(original);
    await expect(page.locator('[data-wumen-static],[data-wumen-hidden]')).toHaveCount(0);
    await toggle(true);
    await expect(title).toBeHidden();
    await account.click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(title).toBeVisible();
  } finally {
    await browser.close();
  }
});

test('company invitation, app card and native authentication stay independently reversible', async () => {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const page = await context.newPage();
    await page.route('**/*', (r) =>
      r.request().url() === 'https://www.linkedin.com/company/example/'
        ? r.fulfill({
            contentType: 'text/html',
            body: readFileSync('tests/fixtures/linkedin-company.html'),
          })
        : r.abort(),
    );
    await page.goto('https://www.linkedin.com/company/example/');
    const overlay = page.locator('.modal__overlay'),
      app = page.locator('.cta-modal');
    await expect(overlay).toBeHidden();
    await expect(app).toBeHidden();
    await expect(page.locator('main')).toHaveAttribute('aria-hidden', 'false');
    await page.locator('article a').click({ trial: true });
    const toggle = async (enabled: boolean) =>
      worker.evaluate(async (value) => {
        await (globalThis as any).chrome.storage.local.set({
          'wumen.settings.v2': { schemaVersion: 2, sites: { linkedin: { enabled: value } } },
        });
      }, enabled);
    await toggle(false);
    await expect(overlay).toBeVisible();
    await expect(app).toBeVisible();
    await expect(page.locator('header')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('[data-wumen-scroll]')).toHaveCount(0);
    await toggle(true);
    await expect(overlay).toBeHidden();
    await page.evaluate(() => document.querySelector('form')!.classList.remove('hidden'));
    await expect(page.locator('input')).toBeVisible();
    await expect(page.locator('[data-wumen-scroll]')).toHaveCount(0);
    await page.evaluate(() => document.querySelector('form')!.classList.add('hidden'));
    await expect(overlay).toBeHidden();
    await page.evaluate(() =>
      document.querySelector('header a')!.addEventListener('click', (e) => e.preventDefault()),
    );
    await page.locator('header a').click();
    await expect(overlay).toBeVisible();
  } finally {
    await context.close();
  }
});
