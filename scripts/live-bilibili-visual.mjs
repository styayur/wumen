// Isolated signed-out Chromium. Observes the public Bilibili home layout with
// and without Wumen; never logs in, submits credentials or replays requests.
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    extension: { type: 'string' },
    out: { type: 'string' },
    screenshots: { type: 'string', default: 'docs/testing/screenshots' },
    width: { type: 'string', default: '1440' },
    height: { type: 'string', default: '900' },
  },
});
if (!values.extension || !values.out)
  throw new Error('Specify --extension=DIR --out=FILE [--screenshots=DIR]');
const extension = path.resolve(values.extension);
const shots = path.resolve(values.screenshots);
mkdirSync(shots, { recursive: true });

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  locale: 'zh-CN',
  viewport: { width: Number(values.width), height: Number(values.height) },
  args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
});
const out = {
  date: new Date().toISOString(),
  browser: context.browser()?.version(),
  viewport: { width: Number(values.width), height: Number(values.height) },
  contentSHA256: createHash('sha256')
    .update(readFileSync(path.join(extension, 'content-scripts/wumen.js')))
    .digest('hex'),
  url: 'https://www.bilibili.com/',
  samples: [],
  result: 'BLOCKED',
};
const persist = () => writeFileSync(values.out, JSON.stringify(out, null, 2) + '\n');

let page;
let worker;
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
    return {
      tag: element.tagName.toLowerCase(),
      id: element.id || null,
      cls:
        typeof element.className === 'string'
          ? element.className.trim().replace(/\s+/g, ' ').slice(0, 140)
          : null,
      role: element.getAttribute('role') || null,
      text: own || null,
      href: element.getAttribute('href') || null,
      rect: rect(element),
      visible: visible(element),
      display: style.display,
      position: style.position,
      background: style.backgroundColor,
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
  const layoutOf = (element) => {
    if (!element) return null;
    const style = getComputedStyle(element);
    const children = [...element.children];
    const visibleChildren = children.filter(visible);
    return {
      selector: pathOf(element),
      display: style.display,
      flexWrap: style.flexWrap,
      gridTemplateColumns: style.gridTemplateColumns,
      gap: style.gap,
      minHeight: style.minHeight,
      rect: rect(element),
      children: children.length,
      visibleChildren: visibleChildren.length,
      hiddenChildren: children
        .filter((child) => !visible(child))
        .slice(0, 8)
        .map((child) => describe(child)),
      childRects: visibleChildren.slice(0, 16).map(rect),
    };
  };

  const cards = [...document.querySelectorAll('.feed-card, .bili-video-card')];
  const parents = new Map();
  for (const card of cards) {
    let node = card.parentElement;
    for (let depth = 0; node && depth < 4; depth += 1) {
      const display = getComputedStyle(node).display;
      if (display.includes('grid') || display.includes('flex')) {
        parents.set(node, layoutOf(node));
        break;
      }
      node = node.parentElement;
    }
  }
  const marked = [
    ...document.querySelectorAll(
      '[data-wumen-live-hidden],[data-wumen-hidden],[data-wumen-gate-login],[data-wumen-gate-promo],[data-wumen-player-hidden]',
    ),
  ].map((element) => ({
    ...describe(element),
    marker:
      element.getAttribute('data-wumen-live-hidden') ??
      element.getAttribute('data-wumen-hidden') ??
      (element.hasAttribute('data-wumen-gate-login')
        ? 'gate-login'
        : element.hasAttribute('data-wumen-gate-promo')
          ? 'gate-promo'
          : 'player-hidden'),
    parent: element.parentElement ? describe(element.parentElement) : null,
    parentLayout: element.parentElement ? layoutOf(element.parentElement) : null,
  }));

  const fixed = [];
  for (const element of document.body?.querySelectorAll('*') ?? []) {
    let style;
    try {
      style = getComputedStyle(element);
    } catch {
      continue;
    }
    if ((style.position === 'fixed' || style.position === 'sticky') && visible(element)) {
      fixed.push(describe(element));
    }
  }

  const header = [
    ...document.querySelectorAll(
      'header a, header button, .bili-header a, .bili-header button, [class*="header"] a, [class*="header"] button',
    ),
  ]
    .filter((element) => {
      const text = (element.innerText || '').trim();
      const href = element.getAttribute('href') || '';
      return (
        /下载|客户端|登录|注册|投稿|直播/.test(text) || /app|download|login|passport/i.test(href)
      );
    })
    .map(describe);

  const liveLinks = [...document.querySelectorAll('a[href*="live.bilibili.com" i]')].map(
    (element) => ({
      ...describe(element),
      ancestors: [element.parentElement, element.parentElement?.parentElement]
        .filter(Boolean)
        .map(describe),
    }),
  );

  const login = [
    ...document.querySelectorAll(
      '[class*="login"], .bili-mini-login, .login-popup, [id^="login-full-panel-"]',
    ),
  ]
    .filter(visible)
    .slice(0, 12)
    .map(describe);

  // Native "广告" placeholders and empty ad slots: the label can remain while
  // the creative is gone. Record the label, its box and its layout parent.
  const adLabels = [...document.querySelectorAll('div, span, aside')]
    .filter((element) => /^广告$/.test((element.textContent ?? '').trim()) && visible(element))
    .slice(0, 10)
    .map((element) => ({
      ...describe(element),
      parent: describe(element.parentElement),
      grandparent: describe(element.parentElement?.parentElement),
      parentLayout: layoutOf(element.parentElement),
    }));

  const grids = [...parents.values()];
  const gaps = grids.map((grid) => {
    const rows = new Map();
    for (const r of grid.childRects) {
      const key = Math.round(r.y / 20) * 20;
      rows.set(key, (rows.get(key) ?? 0) + r.w);
    }
    const width = grid.rect?.w ?? 0;
    return {
      selector: grid.selector,
      rect: grid.rect,
      widestRowFill: Math.max(0, ...[...rows.values()]),
      width,
      rows: rows.size,
    };
  });

  const navPromo = [
    ...document.querySelectorAll(
      '.right-entry__main > .right-entry__item, a.left-entry__item-trigger[href*="app.bilibili.com"], .login-tip, .login-btn',
    ),
  ].map(describe);

  const swipe = [...document.querySelectorAll('.recommended-swipe')].map((element) => {
    const style = getComputedStyle(element);
    const shim = element.querySelector('.recommended-swipe-shim');
    const body = element.querySelector('.recommended-swipe-body');
    const carousel = element.querySelector('.carousel');
    return {
      rect: rect(element),
      display: style.display,
      shim: shim ? describe(shim) : null,
      body: body ? describe(body) : null,
      carousel: carousel
        ? {
            ...describe(carousel),
            children: carousel.children.length,
            visibleChildren: [...carousel.children].filter(visible).length,
            imgs: carousel.querySelectorAll('img').length,
          }
        : null,
    };
  });

  const liveCards = [...document.querySelectorAll('.bili-live-card')].map(describe);

  return {
    path: location.pathname,
    title: document.title,
    bodyText: (document.body?.innerText ?? '').slice(0, 120),
    cardCount: cards.length,
    visibleCards: cards.filter(visible).length,
    markedCount: marked.length,
    marked,
    grids,
    gaps,
    fixed,
    header,
    navPromo,
    swipe,
    liveCards,
    liveLinks,
    login,
    adLabels,
    overlays: fixed.filter((entry) => /登录|直播|下载|客户端/.test(entry.text ?? '')).slice(0, 20),
  };
};

async function snapshot(label) {
  const dom = await page.evaluate(probe);
  const diag = await worker.evaluate(async () => {
    const tab = (await globalThis.chrome.tabs.query({})).find((t) =>
      t.url?.startsWith('https://www.bilibili.com/'),
    );
    if (!tab) return null;
    const d = (await globalThis.chrome.tabs.sendMessage(tab.id, { type: 'wumen:get-diagnostics' }))
      ?.diagnostics;
    if (!d) return null;
    return {
      running: d.running,
      gate: d.gate?.gateType,
      allowed: d.corePerformance?.gateAllowed,
      page: d.corePerformance?.pageType,
      errors: d.errors.length,
      hiddenRules: d.ruleStats,
      live: d.ruleStats?.find((stat) => stat.ruleId === 'bilibili-live-recommendations'),
      applyCount: d.applyCount,
      status: d.status,
    };
  });
  const sample = { label, stage, diag, dom };
  out.samples.push(sample);
  persist();
  return sample;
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

async function setBilibiliEnabled(enabled) {
  await worker.evaluate(async (value) => {
    const key = 'wumen.settings.v2';
    const state = (await globalThis.chrome.storage.local.get(key))[key] ?? {
      schemaVersion: 2,
      sites: {},
    };
    state.sites.bilibili = { ...state.sites.bilibili, enabled: value };
    await globalThis.chrome.storage.local.set({ [key]: state });
  }, enabled);
  await page.waitForTimeout(2600);
}

try {
  worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent('serviceworker', { timeout: 15000 }));
  page = await context.newPage();
  stage = 'navigation';
  const response = await page.goto(out.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  out.http = response?.status();
  stage = 'settle';
  await page.waitForTimeout(8000);
  await dismissMasks();
  await page.waitForTimeout(1500);
  await snapshot('enabled');
  await shot('bilibili-alpha3-enabled.png');
  await shot('bilibili-alpha3-enabled-full.png', true);

  stage = 'scroll';
  await page.mouse.move(720, 500);
  await page.mouse.wheel(0, 1300);
  await page.waitForTimeout(2800);
  await dismissMasks();
  await snapshot('scrolled');
  await shot('bilibili-alpha3-scrolled.png');

  stage = 'hover';
  const cards = page.locator('.feed-card, .bili-video-card').filter({ visible: true });
  const count = Math.min(4, await cards.count());
  for (let index = 0; index < count; index += 1) {
    await cards
      .nth(index)
      .hover({ timeout: 2500 })
      .catch(() => {});
    await page.waitForTimeout(700);
  }
  await snapshot('hover');
  await shot('bilibili-alpha3-hover.png');

  stage = 'hover-live';
  const liveEntry = page.locator('a.left-entry__item-trigger[href*="live.bilibili.com"]').first();
  if ((await liveEntry.count()) > 0) {
    await liveEntry.hover({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(2000);
    await snapshot('hover-live');
    await shot('bilibili-alpha3-hover-live.png');
    await page.keyboard.press('Escape').catch(() => {});
    await page.mouse.move(10, 10);
  }

  stage = 'disabled';
  await setBilibiliEnabled(false);
  await snapshot('disabled');
  await shot('bilibili-alpha3-disabled.png');
  await shot('bilibili-alpha3-disabled-full.png', true);

  stage = 're-enabled';
  await setBilibiliEnabled(true);
  await snapshot('re-enabled');
  await shot('bilibili-alpha3-reenabled.png');

  stage = 'login-open';
  const loginEntry = page
    .locator('header a, header button, .bili-header a, .bili-header button')
    .filter({ hasText: /^登录$/ })
    .first();
  out.loginEntry = (await loginEntry.count()) > 0;
  if (out.loginEntry) {
    await loginEntry.click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(2000);
    await snapshot('login-open');
    await shot('bilibili-alpha3-login.png');
    stage = 'login-close';
    const close = page
      .locator(
        '.bili-mini-login .close, .bili-mini-login [class*="close"], .login-popup .close, [class*="login"] [class*="close"], [id^="login-full-panel-"] svg',
      )
      .first();
    if (await close.count()) await close.click({ timeout: 3000 }).catch(() => {});
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(1600);
    await snapshot('login-closed');
  } else {
    out.loginEntry = 'NOT_OBSERVED';
  }

  stage = 'detail';
  const detailResponse = await page.goto('https://www.bilibili.com/video/BV1GJ411x7h7', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  out.detailHttp = detailResponse?.status();
  await page.waitForTimeout(8000);
  await dismissMasks();
  await snapshot('detail-enabled');
  await shot('bilibili-alpha3-detail-enabled.png');
  await setBilibiliEnabled(false);
  await snapshot('detail-disabled');
  await shot('bilibili-alpha3-detail-disabled.png');
  await setBilibiliEnabled(true);
  await snapshot('detail-reenabled');
  await shot('bilibili-alpha3-detail-reenabled.png');

  out.result = 'OBSERVED';
} catch (error) {
  out.stoppedAt = stage;
  out.error = error?.name ?? 'error';
} finally {
  await context.close().catch(() => {});
  persist();
  console.info(out.result, out.stoppedAt ?? '', out.error ?? '');
}
