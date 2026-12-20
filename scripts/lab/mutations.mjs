import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { fingerprint, discover } from './fingerprint.mjs';
import { buildEvidence } from '../build-evidence.mjs';
import path from 'node:path';

const examples = [
  ['en-US', 'Sign up to see more', 'Sign up', 'Close'],
  ['zh-CN', '登录或注册', '注册', '关闭'],
  ['zh-TW', '登入或註冊', '註冊', '關閉'],
  ['ja-JP', '新規登録してもっと見る', '新規登録', '閉じる'],
];
const holdout = JSON.parse(
  readFileSync(new URL('../../tests/fixtures/holdout.json', import.meta.url), 'utf8'),
);

export function corpus(seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new TypeError('Expected a uint32 seed');
  let x = seed;
  const next = () => (x = (Math.imul(1664525, x) + 1013904223) >>> 0);
  const rows = [];
  for (const [locale, phrase, action, close] of examples) {
    for (const extra of [
      'none',
      'none',
      'none',
      'form',
      'captcha',
      'gate',
      'video',
      'article',
      'navigation',
      'link',
      'long',
      'age',
      'payment',
      'embed',
      'editing',
      'search',
    ]) {
      const token = next();
      rows.push({
        locale,
        phrase,
        action,
        close,
        extra,
        positive: extra === 'none',
        name: 'slot-' + token,
        depth: (token >>> 8) % 4,
        reverse: !!(token & 1),
        overlay: !!(token & 4),
        partition: 'development',
      });
    }
  }
  return [
    ...rows,
    ...holdout.map((r, i) => ({
      ...r,
      partition: 'holdout',
      name: 'fixed-' + i,
      depth: 2,
      reverse: i % 2 === 0,
      overlay: i % 3 === 0,
      close: examples.find((e) => e[0] === r.locale)[3],
    })),
  ];
}

function mount(cases) {
  const host = document.createElement('div');
  host.id = 'set';
  for (const item of cases) {
    const card = document.createElement('aside');
    card.className = item.name;
    card.lang = item.locale;
    card.style.cssText = item.overlay
      ? 'position:fixed;bottom:0;width:250px;z-index:1'
      : 'width:250px';
    const heading = document.createElement('h2');
    heading.textContent = item.phrase;
    const cta = document.createElement('button');
    cta.textContent = item.action;
    const close = document.createElement('button');
    close.textContent = item.close;
    let parent = card;
    for (let i = 0; i < item.depth; i++) parent = parent.appendChild(document.createElement('div'));
    parent.append(heading, ...(item.reverse ? [close, cta] : [cta, close]));
    const element =
      {
        form: 'form',
        captcha: 'div',
        video: 'video',
        article: 'article',
        navigation: 'nav',
        link: 'a',
        embed: 'iframe',
        editing: 'section',
        search: 'input',
      }[item.extra] || 'span';
    if (item.extra !== 'none') {
      const extra = document.createElement(element);
      if (item.extra === 'form') {
        const input = document.createElement('input');
        input.type = 'password';
        extra.append(input);
      }
      if (item.extra === 'captcha') extra.setAttribute('data-sitekey', 'fixture');
      if (item.extra === 'link') {
        extra.href = '/settings';
        extra.textContent = 'Settings';
      }
      if (item.extra === 'long') extra.textContent = 'x'.repeat(1200);
      if (item.extra === 'gate') extra.textContent = 'Verification required';
      if (item.extra === 'age') extra.textContent = 'Age check';
      if (item.extra === 'payment') extra.textContent = 'Subscription required';
      if (item.extra === 'editing') extra.setAttribute('contenteditable', 'true');
      if (item.extra === 'search') extra.type = 'search';
      parent.append(extra);
    }
    host.append(card);
  }
  document.getElementById('set')?.remove();
  document.body.append(host);
}

function observe() {
  return [...document.querySelectorAll('#set > aside')].map(
    (root) =>
      !root.getClientRects().length ||
      !!root.querySelector('[data-wumen-hidden]') ||
      !!root.closest('[data-wumen-hidden]'),
  );
}

export function summarize(rows) {
  const positive = rows.filter((r) => r.positive),
    negative = rows.filter((r) => !r.positive);
  return {
    total: rows.length,
    positive: positive.length,
    protected: negative.length,
    hits: positive.filter((r) => r.hidden).length,
    falseHides: negative.filter((r) => r.hidden).length,
    passed: rows.filter((r) => r.hidden === r.positive).length,
    restored: rows.filter((r) => r.restored).length,
    discovery: positive.filter((r) => r.discovery.status.endsWith('-candidate')).length,
  };
}

export async function mutations(seed, extension) {
  const { chromium } = await import('@playwright/test');
  const ext = path.resolve(extension);
  const samples = corpus(seed),
    rows = [];
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
  });
  try {
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent('serviceworker', { timeout: 15000 }));
    const set = async (enabled) =>
      worker.evaluate(
        async (enabled) =>
          globalThis.chrome.storage.local.set({
            'wumen.settings.v2': { schemaVersion: 2, sites: { threads: { enabled } } },
          }),
        enabled,
      );
    await context.route('**/*', (route) =>
      route.request().url() === 'https://www.threads.com/'
        ? route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><nav><a href="/login">Log in</a></nav><main style="height:1800px"><a href="/post/demo">Story</a></main>',
          })
        : route.abort(),
    );
    // CAPTCHA is a page-wide veto. Keep that whole co-existence trial, and
    // also exercise each ordinary card without a verification challenge.
    for (const challenge of [false, true])
      for (const width of [1280, 820]) {
        const cases = challenge ? samples : samples.filter((item) => item.extra !== 'captcha');
        await set(false);
        const page = await context.newPage();
        await page.setViewportSize({ width, height: 900 });
        await page.goto('https://www.threads.com/');
        await page.evaluate(mount, cases);
        const features = [];
        for (const el of await page.locator('#set > aside').elementHandles())
          features.push(await el.evaluate(fingerprint));
        await set(true);
        await page.waitForTimeout(1200);
        for (const round of [0, 1]) {
          if (round) {
            await page.evaluate(mount, cases);
            await page.waitForTimeout(950);
          }
          const hidden = await page.evaluate(observe);
          await set(false);
          await page.waitForTimeout(600);
          const rollback = await page.evaluate(observe);
          if (
            hidden.length !== cases.length ||
            rollback.length !== cases.length ||
            !(await page.locator('main a').isVisible()) ||
            !(await page.locator('nav a').isVisible())
          )
            throw new Error('Incomplete mutation run or missing native links');
          for (const [i, c] of cases.entries()) {
            rows.push({
              width,
              round,
              challenge,
              id: samples.indexOf(c),
              locale: c.locale,
              partition: c.partition,
              extra: c.extra,
              positive: !challenge && c.positive,
              hidden: hidden[i],
              restored: !rollback[i],
              features: features[i],
              discovery: discover(features[i], features[0]),
            });
          }
          if (!round) await set(true);
        }
        await page.close();
      }
    return {
      type: 'offline-synthetic',
      seed,
      browser: context.browser().version(),
      time: new Date().toISOString(),
      build: buildEvidence(ext),
      all: summarize(rows),
      holdout: summarize(rows.filter((r) => r.partition === 'holdout')),
      rows,
    };
  } finally {
    await context.close();
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const result = await mutations(
    Number(process.argv[3] ?? 20261220),
    process.argv[2] ?? '.output/chrome-mv3',
  );
  console.info(JSON.stringify(result, null, 2));
  if (
    [result.all, result.holdout].some(
      (m) => !m.positive || m.hits / m.positive < 0.9 || m.falseHides || m.restored !== m.total,
    )
  )
    process.exitCode = 1;
}
