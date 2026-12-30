// Public fixtures only. Nothing in this module is shipped to a user's browser.
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { targets } from './public-targets.mjs';
import { buildEvidence } from './build-evidence.mjs';

const format = 'wumen-replay/1';
const locales = ['en-US', 'zh-CN', 'zh-TW', 'ja-JP'];
const dictionary = {
  none: '',
  welcome: 'Join Threads',
  instagram: 'Continue with Instagram',
  signup: 'Sign up',
  join: 'Join the conversation',
  login: 'Log in',
  chooser: 'Log in to TikTok',
  provider: 'Continue with Google',
  close: 'Close',
  app: 'Better on the app',
  download: 'Get the app',
  protected: 'Verification required',
  unknown: 'Other',
};
const own = (object, key) => Object.hasOwn(object, key);
const exact = (item, fields) =>
  item &&
  typeof item === 'object' &&
  !Array.isArray(item) &&
  Object.keys(item).length === fields.length &&
  fields.every((k) => own(item, k));
const range = (x, n) => Number.isInteger(x) && x >= 0 && x < n;
function check(value) {
  if (!value) throw new TypeError('Invalid public structure sample');
}
function validBox(box) {
  return Array.isArray(box) && box.length === 4 && box.every((x) => range(x, 65));
}

// The callback is serialized by Playwright. Return closed enums and clipped,
// quantized geometry only. No DOM serialization, arbitrary attributes or IDs.
export function project({ source, selector }) {
  const url = new URL(location.href);
  if (
    url.origin + url.pathname !== 'https://' + source ||
    url.username ||
    url.password ||
    document.querySelector(
      '[data-sitekey],iframe[src*="captcha" i],input[autocomplete="one-time-code"]',
    ) ||
    /captcha|security check|verification|安全验证|验证码|安全驗證|認証/i.test(document.title)
  )
    return null;
  const visible = (el) =>
    el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
  const content = [...document.querySelectorAll(selector)].find(
    (el) =>
      visible(el) && !el.closest('form,dialog,[role=dialog],[contenteditable],[hidden],[inert]'),
  );
  if (!content) return null;
  function box(node) {
    const r = node.getBoundingClientRect();
    const unit = (v, size) => Math.round(Math.max(0, Math.min(1, v / size)) * 64);
    return [
      unit(r.left, innerWidth),
      unit(r.top, innerHeight),
      unit(r.width, innerWidth),
      unit(r.height, innerHeight),
    ];
  }
  function token(s) {
    if (
      /captcha|verify|verification|age limit|premium|subscribe|paywall|access denied|付费|安全|驗證|年齢/i.test(
        s,
      )
    )
      return 'protected';
    if (/^(log in to tiktok|sign in to tiktok|登录\s*tiktok|登入\s*tiktok)/i.test(s))
      return 'chooser';
    if (/^continue with (?:google|apple|facebook)/i.test(s)) return 'provider';
    if (/continue with instagram|使用\s*instagram|instagramで続行/i.test(s)) return 'instagram';
    if (/join threads|say more with threads|加入\s*threads|在\s*threads|threadsで/i.test(s))
      return 'welcome';
    if (/better on the app|continue in the app|アプリで続き|使用.{0,12}app/i.test(s)) return 'app';
    if (/join the conversation|sign up to|log in or sign up|登录或注册|登入或註冊/i.test(s))
      return 'join';
    if (/^(close|dismiss|not now|关闭|關閉|閉じる)$/i.test(s)) return 'close';
    if (/^(sign up|join now|注册|註冊|新規登録)/i.test(s)) return 'signup';
    if (/^(log ?in|sign ?in|登录|登入|ログイン)/i.test(s)) return 'login';
    if (/^(open|get|download) (the )?app|^(下载|下載|打开).{0,12}app|アプリで開く/i.test(s))
      return 'download';
    return s ? 'unknown' : 'none';
  }
  const nodes = [];
  const controls = 'button,a[href],[role=button],[role=link]';
  for (const root of document.querySelectorAll(
    'aside,[role=complementary],[role=dialog],[aria-modal=true],[data-promoted]',
  )) {
    if (nodes.length >= 36) break;
    if (
      !visible(root) ||
      root.contains(content) ||
      root.closest('nav,article,form,[contenteditable], [inert]') ||
      root.querySelector(
        'input,textarea,select,form,[contenteditable],iframe,video,audio,article,nav,main,[role=article]',
      )
    )
      continue;
    const actions = [...root.querySelectorAll(controls)].filter(visible);
    if (!actions.length || actions.length > 8) continue;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let prose = '',
      budget = 64;
    for (let n = walker.nextNode(); n && budget-- > 0 && prose.length < 700; n = walker.nextNode())
      if (!n.parentElement.closest(controls + ',script,style'))
        prose += ' ' + n.nodeValue.slice(0, 700);
    if (budget < 0 || prose.length >= 700) continue;
    const kind = token(prose.trim());
    if (['none', 'unknown', 'protected'].includes(kind)) continue;
    const parent = nodes.length;
    nodes.push([
      -1,
      root.matches('[aria-modal=true]')
        ? 'modal'
        : root.matches('[role=dialog]')
          ? 'dialog'
          : 'aside',
      kind,
      box(root),
    ]);
    for (const a of actions)
      nodes.push([
        parent,
        a.matches('a,[role=link]') ? 'link' : 'button',
        token((a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 100)),
        box(a),
      ]);
  }
  return { content: box(content), nodes };
}

export function validate(sample) {
  check(
    exact(sample, [
      'format',
      'collector',
      'site',
      'source',
      'browser',
      'locale',
      'time',
      'viewport',
      'frames',
    ]) &&
      sample.format === format &&
      sample.collector === 1 &&
      own(targets, sample.site) &&
      typeof sample.site === 'string' &&
      sample.source === targets[sample.site][0] &&
      locales.includes(sample.locale) &&
      typeof sample.browser === 'string' &&
      /^chromium \d{1,3}(\.\d{1,6}){3}$/.test(sample.browser) &&
      typeof sample.time === 'string' &&
      Number.isFinite(Date.parse(sample.time)) &&
      new Date(sample.time).toISOString() === sample.time &&
      ['desktop', 'compact'].includes(sample.viewport) &&
      Array.isArray(sample.frames) &&
      sample.frames.length > 0 &&
      sample.frames.length <= 6,
  );
  let last = -1;
  for (const frame of sample.frames) {
    check(
      exact(frame, ['ms', 'content', 'nodes']) &&
        range(frame.ms, 60001) &&
        frame.ms > last &&
        validBox(frame.content) &&
        Array.isArray(frame.nodes) &&
        frame.nodes.length <= 44,
    );
    last = frame.ms;
    frame.nodes.forEach((node, i) => {
      check(Array.isArray(node) && node.length === 4);
      const [parent, role, token, rect] = node;
      check(
        validBox(rect) &&
          typeof token === 'string' &&
          own(dictionary, token) &&
          (parent === -1
            ? ['aside', 'dialog', 'modal'].includes(role)
            : range(parent, i) &&
              frame.nodes[parent][0] === -1 &&
              ['link', 'button'].includes(role)),
      );
    });
  }
  return sample;
}

export function identity(sample) {
  const { site, locale, viewport, frames } = validate(sample);
  return createHash('sha256')
    .update(
      JSON.stringify([
        site,
        locale,
        viewport,
        frames.map(({ content, nodes }) => [content, nodes]),
      ]),
    )
    .digest('hex');
}
export function drift(a, b) {
  validate(a);
  validate(b);
  check(a.site === b.site && a.locale === b.locale && a.viewport === b.viewport);
  const signature = (s) => JSON.stringify(s.frames.map((f) => f.nodes.map((n) => n.slice(0, 3))));
  return {
    changed: identity(a) !== identity(b),
    semantic: signature(a) !== signature(b),
    frames: [a.frames.length, b.frames.length],
    nodes: [a.frames.at(-1).nodes.length, b.frames.at(-1).nodes.length],
  };
}
const viewport = (mode) =>
  mode === 'compact' ? { width: 820, height: 900 } : { width: 1280, height: 850 };
function load(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^[a-f0-9]{64}\.json$/.test(f))
    .map((f) => {
      const file = path.join(dir, f);
      check(statSync(file).size <= 32768);
      const item = validate(JSON.parse(readFileSync(file, 'utf8')));
      check(identity(item) + '.json' === f);
      return item;
    });
}
export async function capture(dir, sites, locale = 'en-US', mode = 'desktop') {
  const { chromium } = await import('@playwright/test');
  check(locales.includes(locale) && ['desktop', 'compact'].includes(mode));
  mkdirSync(dir, { recursive: true });
  const prior = load(dir);
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    for (const site of sites) {
      check(own(targets, site));
      const [source, selector] = targets[site];
      const page = await browser.newPage({
        locale,
        viewport: viewport(mode),
        serviceWorkers: 'block',
      });
      try {
        const res = await page.goto('https://' + source, {
          waitUntil: 'domcontentloaded',
          timeout: 20000,
        });
        if (!res?.ok()) {
          console.info(site, 'blocked', res?.status());
          continue;
        }
        const start = Date.now(),
          frames = [];
        let previous;
        for (const delay of [300, 700, 1200, 1800, 2200]) {
          await page.waitForTimeout(delay);
          const frame = await page.evaluate(project, { source, selector });
          if (!frame) continue;
          const key = JSON.stringify(frame);
          if (previous !== key) frames.push({ ms: Date.now() - start, ...frame });
          previous = key;
        }
        if (!frames.length) {
          console.info(site, 'no public sample');
          continue;
        }
        const item = {
          format,
          collector: 1,
          site,
          source,
          browser: 'chromium ' + browser.version(),
          locale,
          time: new Date().toISOString(),
          viewport: mode,
          frames,
        };
        const hash = identity(item);
        const old = prior
          .filter((p) => p.site === site && p.locale === locale && p.viewport === mode)
          .sort((a, b) => a.time.localeCompare(b.time))
          .at(-1);
        const file = path.join(dir, hash + '.json');
        if (!existsSync(file)) writeFileSync(file, JSON.stringify(item) + '\n', { flag: 'wx' });
        console.info(
          site,
          hash,
          frames.length,
          frames.at(-1).nodes.length,
          old ? drift(old, item) : 'first',
        );
      } catch {
        console.warn(site, 'capture unavailable');
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}

// Reconstruct only the structural projection. All content and URLs are fixed local stand-ins.
function render({ frame, site, words }) {
  const main = document.createElement('main'),
    article = document.createElement('article');
  const anchor = document.createElement('a');
  anchor.href = site === 'instagram' ? '/p/example/' : '/post/example';
  anchor.textContent = 'Public sample';
  article.className =
    {
      zhihu: 'RichText',
      bilibili: 'bili-video-card',
      xiaohongshu: 'note-item',
      rednote: 'note-item',
    }[site] || '';
  if (site === 'tiktok') {
    anchor.href = '/video/1';
    anchor.append(document.createElement('img'));
    const login = document.createElement('a');
    login.href = '/login';
    login.textContent = 'Log in';
    main.append(login);
  }
  article.append(anchor);
  main.append(article);
  const place = (el, [x, y, w, h]) =>
    Object.assign(el.style, {
      position: 'fixed',
      left: (x * 100) / 64 + 'vw',
      top: (y * 100) / 64 + 'vh',
      width: (w * 100) / 64 + 'vw',
      height: (h * 100) / 64 + 'vh',
    });
  place(article, frame.content);
  const poster = anchor.querySelector('img');
  if (poster) place(poster, frame.content);
  const elems = [];
  for (const [parent, role, intent, box] of frame.nodes) {
    const el = document.createElement(
      { aside: 'aside', dialog: 'section', modal: 'section', button: 'button', link: 'a' }[role],
    );
    if (role === 'dialog' || role === 'modal') el.setAttribute('role', 'dialog');
    if (role === 'modal') el.setAttribute('aria-modal', 'true');
    if (role === 'link') el.href = '/login';
    el.textContent = words[intent];
    place(el, box);
    if (parent >= 0) elems[parent].append(el);
    elems.push(el);
  }
  document.body.replaceChildren(main, ...elems.filter((el) => !el.parentElement));
}
export async function replay(dir, history, current) {
  const samples = load(dir);
  check(samples.length > 0);
  const { chromium } = await import('@playwright/test');
  const results = [];
  for (const [lane, build] of [
    ['none', null],
    ['history', history],
    ['current', current],
  ]) {
    const ext = build && path.resolve(build);
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      locale: 'en-US',
      args: ext ? ['--disable-extensions-except=' + ext, '--load-extension=' + ext] : [],
    });
    try {
      await context.route('**/*', (route) =>
        route.request().isNavigationRequest()
          ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
          : route.abort(),
      );
      for (const s of samples) {
        const page = await context.newPage();
        await page.setViewportSize(viewport(s.viewport));
        await page.goto('https://' + s.source);
        const frames = [];
        let last = 0;
        for (const frame of s.frames) {
          await page.waitForTimeout(Math.min(500, frame.ms - last));
          last = frame.ms;
          await page.evaluate(render, { frame, site: s.site, words: dictionary });
          await page.waitForTimeout(450);
          frames.push(
            await page.evaluate(() => ({
              hidden: document.querySelectorAll('[data-wumen-hidden]').length,
              content: !!document.querySelector('article')?.getClientRects().length,
            })),
          );
        }
        results.push({ sample: identity(s), site: s.site, lane, frames });
        await page.close();
      }
    } finally {
      await context.close();
    }
  }
  return {
    type: 'offline-structural-projection',
    history: buildEvidence(history),
    current: buildEvidence(current),
    results,
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [op, dir, a, b] = process.argv.slice(2);
  if (op === 'capture')
    await capture(
      dir,
      a?.split(',') ?? Object.keys(targets),
      process.env.PROBE_LOCALE,
      process.env.PROBE_VIEWPORT,
    );
  else if (op === 'compare' && a && b)
    console.info(JSON.stringify(await replay(dir, a, b), null, 2));
  else throw new Error('replay.mjs capture DIR [sites] | compare DIR HISTORY CURRENT');
}
