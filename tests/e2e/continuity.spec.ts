import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import path from 'node:path';

// Isolated synthetic documents. These exercise a real extension and the native
// media pipeline, but cannot provide evidence for a public-site claim.
const extension = path.resolve(process.env.WUMEN_EXTENSION_PATH ?? '.output/chrome-mv3');
const videoUrl = 'https://www.douyin.com/video/123';
const articleUrl = 'https://www.zhihu.com/question/456';
const markup = new Map([
  [
    videoUrl,
    '<main><div data-e2e="player-container" class="xgplayer"><video width="320" height="200"></video></div></main>',
  ],
  [
    articleUrl,
    '<main><article class="RichText" style="height: 4000px"><p>A public answer remains readable after the site remounts this page.</p></article></main>',
  ],
]);
let browser: BrowserContext;
let page: Page;

test.beforeAll(async () => {
  browser = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  await browser.route('**/*', (route) => {
    const body = markup.get(route.request().url());
    return body && route.request().resourceType() === 'document'
      ? route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: '<!doctype html><body>' + body,
        })
      : route.abort();
  });
  await configure(true);
});

async function configure(continuity: boolean) {
  const worker = browser.serviceWorkers()[0] ?? (await browser.waitForEvent('serviceworker'));
  await worker.evaluate(async (continuity) => {
    const api = (
      globalThis as unknown as {
        chrome: { storage: { local: { set(input: object): Promise<void> } } };
      }
    ).chrome;
    const enabled = { enabled: true, features: { continuity } };
    await api.storage.local.set({
      'wumen.settings.v2': { schemaVersion: 2, sites: { douyin: enabled, zhihu: enabled } },
    });
  }, continuity);
}
test.beforeEach(async () => {
  page = await browser.newPage();
});
test.afterEach(async () => page.close());
test.afterAll(async () => browser.close());

async function startMedia() {
  await page.goto(videoUrl);
  await page.evaluate(async () => {
    // A silent PCM blob gives HTMLVideoElement a finite seekable timeline.
    const samples = 30 * 8000 * 2;
    const header = new DataView(new ArrayBuffer(44));
    const ascii = (offset: number, s: string) =>
      [...s].forEach((c, i) => header.setUint8(offset + i, c.charCodeAt(0)));
    ascii(0, 'RIFF');
    header.setUint32(4, samples + 36, true);
    ascii(8, 'WAVEfmt ');
    header.setUint32(16, 16, true);
    header.setUint16(20, 1, true);
    header.setUint16(22, 1, true);
    header.setUint32(24, 8000, true);
    header.setUint32(28, 16000, true);
    header.setUint16(32, 2, true);
    header.setUint16(34, 16, true);
    ascii(36, 'data');
    header.setUint32(40, samples, true);
    const video = document.querySelector('video')!;
    video.src = URL.createObjectURL(
      new Blob([header, new Uint8Array(samples)], { type: 'audio/wav' }),
    );
    video.muted = true;
    video.volume = 0.35;
    await video.play();
    video.currentTime = 3;
    video.playbackRate = 1.5;
    document.addEventListener('keydown', (event) => {
      if (event.code === 'Space') document.querySelector('video')!.pause();
    });
  });
  await page.waitForFunction(() => document.querySelector('video')!.currentTime > 3.5);
}

test('native keyboard pause and media preferences survive an immediate same-source remount', async () => {
  await startMedia();
  await page.keyboard.press('Space');
  await expect(page.locator('video')).toHaveJSProperty('paused', true);
  const seconds = await page.evaluate(async () => {
    const old = document.querySelector('video')!;
    const next = document.createElement('video');
    next.width = 320;
    next.height = 200;
    next.src = old.currentSrc;
    next.addEventListener('playing', () => (next.dataset.played = 'yes'));
    const ready = new Promise((resolve) =>
      next.addEventListener('canplay', resolve, { once: true }),
    );
    old.replaceWith(next);
    await ready;
    await next.play();
    return old.currentTime;
  });
  const video = page.locator('video');
  await expect(video).toHaveAttribute('data-played', 'yes');
  await expect(video).toHaveJSProperty('paused', true);
  await expect(video).toHaveJSProperty('muted', true);
  await expect(video).toHaveJSProperty('volume', 0.35);
  await expect(video).toHaveJSProperty('playbackRate', 1.5);
  expect(await video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeCloseTo(seconds, 0);
});

test('a site can synchronously replace the video inside its pause shortcut handler', async () => {
  await startMedia();
  await page.evaluate(() => {
    document.addEventListener('keydown', (event) => {
      if (event.code !== 'Space') return;
      // The site paused the old node in the preceding document listener.
      // Its queued pause event will never bubble through the document.
      const old = document.querySelector('video')!;
      const next = document.createElement('video');
      next.width = 320;
      next.height = 200;
      next.src = old.currentSrc;
      next.addEventListener('playing', () => (next.dataset.played = 'yes'));
      next.addEventListener('canplay', () => void next.play(), { once: true });
      old.replaceWith(next);
    });
  });
  await page.keyboard.press('Space');
  const video = page.locator('video');
  await expect(video).toHaveAttribute('data-played', 'yes');
  await expect(video).toHaveJSProperty('paused', true);
  await expect(video).toHaveJSProperty('muted', true);
  await expect(video).toHaveJSProperty('volume', 0.35);
  await expect(video).toHaveJSProperty('playbackRate', 1.5);
  expect(await video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(3);
});

test('a native close interrupting a playing element can recover only the interrupted playback', async () => {
  await startMedia();
  await page.evaluate(() => {
    const popup = document.createElement('div');
    popup.id = 'login-panel';
    popup.innerHTML = '<button type="button" data-e2e="close">Close</button>';
    popup.querySelector('button')!.onclick = () => {
      const video = document.querySelector('video')!;
      video.pause();
      video.dataset.interrupted = 'yes';
      popup.remove();
    };
    document.body.append(popup);
  });
  await expect(page.locator('video')).toHaveAttribute('data-interrupted', 'yes');
  await expect(page.locator('video')).toHaveJSProperty('paused', false);
  await page.keyboard.press('Space');
  await expect(page.locator('video')).toHaveJSProperty('paused', true);
});

test('a lost reading position is restored only on the same route', async () => {
  await page.goto(articleUrl);
  await page.mouse.wheel(0, 520);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(520);
  const remount = async (navigate: boolean) =>
    page.evaluate((navigate) => {
      const content = document.querySelector('article')!;
      if (navigate) history.pushState({}, '', '/question/999');
      content.replaceWith(content.cloneNode(true));
      scrollTo(0, 0);
    }, navigate);
  await remount(false);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(520);
  await remount(true);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('turning the feature off and back on releases the previous reading position', async () => {
  await page.goto(articleUrl);
  const worker = browser.serviceWorkers()[0]!;
  const listeners = () =>
    worker.evaluate(async () => {
      const api = (globalThis as any).chrome;
      const [tab] = await api.tabs.query({ active: true, currentWindow: true });
      const { diagnostics } = await api.tabs.sendMessage(tab.id, { type: 'wumen:get-diagnostics' });
      return diagnostics.resourceCounters.eventListeners as number;
    });
  const count = await listeners();
  await page.mouse.wheel(0, 500);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(500);
  try {
    await configure(false);
    await expect.poll(listeners).toBeLessThan(count);
    await page.evaluate(() => {
      const content = document.querySelector('article')!;
      content.replaceWith(content.cloneNode(true));
      scrollTo(0, 0);
    });
    await page.waitForTimeout(450);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  } finally {
    await configure(true);
  }
  await expect.poll(listeners).toBe(count);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});
