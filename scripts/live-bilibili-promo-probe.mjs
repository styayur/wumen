// Signed-out Chromium, no extension. Enumerates the native Bilibili home DOM
// for the promo surfaces the alpha.3 acceptance could not observe: the
// top-right download/login entries, the hover login popover, the hover live
// card, the bottom-right login guide and the sidebar swipe shim. Never logs
// in, submits credentials or clicks through to authentication.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    screenshots: { type: 'string', default: 'docs/testing/screenshots' },
    url: { type: 'string', default: 'https://www.bilibili.com/' },
    width: { type: 'string', default: '1536' },
    height: { type: 'string', default: '960' },
  },
});
if (!values.out) throw new Error('Specify --out=FILE');
const shots = path.resolve(values.screenshots);
mkdirSync(shots, { recursive: true });

const viewport = { width: Number(values.width), height: Number(values.height) };
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  locale: 'zh-CN',
  viewport,
});
const out = {
  date: new Date().toISOString(),
  browser: context.browser()?.version(),
  viewport,
  url: values.url,
  mode: 'native',
  samples: [],
  result: 'BLOCKED',
};
const persist = () => writeFileSync(values.out, JSON.stringify(out, null, 2) + '\n');

let page;
let stage = 'startup';

const probe = () => {
  const visible = (element) => {
    if (!element) return false;
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return (
      rect.width > 1 &&
      rect.height > 1 &&
      style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      Number(style.opacity || 1) > 0.01
    );
  };
  const rect = (element) => {
    if (!element) return null;
    const r = element.getBoundingClientRect();
    return {
      x: Math.round(r.x),
      y: Math.round(r.y),
      w: Math.round(r.width),
      h: Math.round(r.height),
    };
  };
  const describe = (element) => {
    if (!element) return null;
    const style = getComputedStyle(element);
    const own = (element.innerText || element.getAttribute('aria-label') || '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 90);
    const blueish = (() => {
      const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(style.backgroundColor);
      if (!m) return false;
      const [, r, g, b] = m.map(Number);
      return b > 140 && g < 150 && r < 120;
    })();
    return {
      tag: element.tagName.toLowerCase(),
      id: element.id || null,
      cls:
        typeof element.className === 'string'
          ? element.className.trim().replace(/\s+/g, ' ').slice(0, 160)
          : null,
      role: element.getAttribute('role') || null,
      text: own || null,
      href: element.getAttribute('href') || null,
      rect: rect(element),
      visible: visible(element),
      display: style.display,
      visibility: style.visibility,
      opacity: style.opacity,
      position: style.position,
      background: style.backgroundColor,
      bgImage: style.backgroundImage.slice(0, 80),
      blueish,
      zIndex: style.zIndex,
    };
  };
  const pathOf = (element) => {
    const parts = [];
    let node = element;
    for (let depth = 0; node && depth < 5; depth += 1) {
      let part = node.tagName.toLowerCase();
      if (node.id) part += '#' + node.id;
      else if (typeof node.className === 'string' && node.className.trim())
        part += '.' + node.className.trim().split(/\s+/).slice(0, 2).join('.');
      parts.unshift(part);
      node = node.parentElement;
    }
    return parts.join(' > ');
  };

  const rightEntries = [
    ...document.querySelectorAll('.right-entry__main > *, .right-entry > *'),
  ].map((element) => ({
    ...describe(element),
    path: pathOf(element),
    child: element.firstElementChild ? describe(element.firstElementChild) : null,
  }));

  const loginElements = [
    ...document.querySelectorAll('[class*="login"], [class*="unlogin"], .v-popover-content'),
  ]
    .filter(visible)
    .slice(0, 14)
    .map((element) => ({ ...describe(element), path: pathOf(element) }));

  const liveFloat = [
    ...document.querySelectorAll(
      '.pop-live-small-mode, [class*="pop-live"], [class*="live-preview"], [class*="live-card"]',
    ),
  ]
    .filter(visible)
    .slice(0, 10)
    .map((element) => ({ ...describe(element), path: pathOf(element) }));

  const shim = [...document.querySelectorAll('[class*="swipe-shim"], [class*="swipe"]')].map(
    (element) => {
      const style = getComputedStyle(element);
      const children = [...element.children];
      return {
        selector: pathOf(element),
        rect: rect(element),
        display: style.display,
        position: style.position,
        children: children.length,
        visibleChildren: children.filter(visible).length,
        childDetails: children.slice(0, 6).map((child) => ({
          ...describe(child),
          children: child.children.length,
          imgs: child.querySelectorAll('img').length,
          skeleton:
            typeof child.className === 'string' &&
            /skeleton|lazy|placeholder|shimmer/i.test(child.className),
        })),
      };
    },
  );

  const emptyWide = [...document.querySelectorAll('div, section, aside')]
    .filter((element) => {
      if (!visible(element)) return false;
      const r = element.getBoundingClientRect();
      if (r.width < 160 || r.height < 120) return false;
      const style = getComputedStyle(element);
      const hasVisual =
        style.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
        Number(style.opacity || 1) < 0.99 ||
        element.querySelector('img, video, canvas, iframe') !== null ||
        (element.innerText || '').trim().length > 0;
      if (hasVisual) return false;
      const depth = element.children.length;
      return depth >= 0 && depth <= 3;
    })
    .slice(0, 10)
    .map((element) => ({ ...describe(element), selector: pathOf(element) }));

  const loginTipAncestors = [...document.querySelectorAll('.login-tip')]
    .filter(visible)
    .slice(0, 2)
    .map((element) => {
      let node = element;
      const chain = [];
      for (let depth = 0; node && depth < 6; depth += 1, node = node.parentElement) {
        chain.push(describe(node));
      }
      return chain;
    });

  const livePositioned = [...document.querySelectorAll('[class*="live"]')]
    .filter((element) => {
      if (!visible(element)) return false;
      const style = getComputedStyle(element);
      return style.position === 'fixed' || style.position === 'absolute';
    })
    .slice(0, 14)
    .map((element) => ({ ...describe(element), path: pathOf(element) }));

  const carousel = [
    ...document.querySelectorAll('.recommended-swipe-body .carousel, .recommended-swipe .carousel'),
  ].map((element) => ({
    selector: pathOf(element),
    rect: rect(element),
    visible: visible(element),
    children: element.children.length,
    visibleChildren: [...element.children].filter(visible).length,
    imgs: element.querySelectorAll('img').length,
    childDetails: [...element.children].slice(0, 6).map((child) => describe(child)),
  }));

  const skeletons = [
    ...document.querySelectorAll('.bili-video-card__skeleton, [class*="skeleton"]'),
  ]
    .filter(visible)
    .slice(0, 12)
    .map((element) => ({ ...describe(element), selector: pathOf(element) }));

  return {
    path: location.pathname,
    title: document.title,
    rightEntries,
    loginElements,
    liveFloat,
    loginTipAncestors,
    livePositioned,
    shim,
    carousel,
    skeletons,
    emptyWide,
  };
};

async function snap(label) {
  const dom = await page.evaluate(probe);
  out.samples.push({ label, stage, dom });
  persist();
  return dom;
}

async function shot(name, fullPage = false) {
  await page.screenshot({ path: path.join(shots, name), fullPage });
}

async function dismissMasks() {
  for (const text of ['我知道了', '知道了']) {
    const button = page.getByText(text, { exact: true }).first();
    if (await button.count()) {
      await button.click({ timeout: 1500 }).catch(() => {});
      await page.waitForTimeout(400);
    }
  }
}

try {
  page = await context.newPage();
  stage = 'navigation';
  const response = await page.goto(values.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  out.http = response?.status();
  stage = 'settle';
  await page.waitForTimeout(8000);
  await dismissMasks();
  await page.waitForTimeout(1200);
  await snap('settle');
  await shot('bilibili-promo-native-settle.png');
  await shot('bilibili-promo-native-settle-full.png', true);

  stage = 'hover-login';
  const loginWrap = page.locator('.header-avatar-unlogin-wrap, [class*="unlogin"]').first();
  out.loginWrapCount = await page
    .locator('.header-avatar-unlogin-wrap, [class*="unlogin"]')
    .count();
  if (out.loginWrapCount > 0) {
    await loginWrap.hover({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(1800);
    await snap('hover-login');
    await shot('bilibili-promo-native-hover-login.png');
    await page.mouse.move(10, 10);
  }

  stage = 'hover-live';
  const liveEntry = page.locator('a[href*="live.bilibili.com"]').first();
  out.liveEntryCount = await page.locator('a[href*="live.bilibili.com"]').count();
  if (out.liveEntryCount > 0) {
    await liveEntry.hover({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(1800);
    await snap('hover-live');
    await shot('bilibili-promo-native-hover-live.png');
    await page.mouse.move(10, 10);
  }

  stage = 'scroll';
  for (const offset of [900, 1800, 2700, 3600]) {
    await page.mouse.wheel(0, offset);
    await page.waitForTimeout(1400);
    await dismissMasks();
    await snap(`scroll-${offset}`);
  }
  await shot('bilibili-promo-native-scrolled.png');

  stage = 'bottom';
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(2000);
  await snap('bottom');
  await shot('bilibili-promo-native-bottom.png');

  out.result = 'OBSERVED';
} catch (error) {
  out.stoppedAt = stage;
  out.error = `${error?.name}: ${error?.message}`;
} finally {
  await context.close().catch(() => {});
  persist();
  console.info(out.result, out.stoppedAt ?? '', out.error ?? '');
}
