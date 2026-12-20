// Offline, synthetic comparisons only. No upstream add-on is granted browser
// permissions. The third-party lanes require audited local snapshots by SHA256.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { buildEvidence } from './build-evidence.mjs';
import { replay } from './replay.mjs';

const [history, current, snapshots] = process.argv.slice(2);
if (!history || !current) throw new Error('bench.mjs HISTORY_DIR CURRENT_DIR [SNAPSHOTS_DIR]');
const cases = [
  [
    'threads',
    'welcome',
    '<div role="dialog" aria-modal="true"><h2>Join Threads</h2><div role="button"><svg aria-label="Instagram"></svg>Continue with Instagram</div></div>',
  ],
  [
    'threads',
    'account',
    '<div role="dialog" aria-modal="true"><form>Sign in to continue<input type="password"><button>Sign in</button><button>Close</button></form></div>',
  ],
  [
    'reddit',
    'upsell',
    '<div role="dialog" id="desktop-dynamic-upsell-dialog">Join Reddit <button>Sign up</button><button>Close</button></div>',
  ],
  [
    'reddit',
    'renamed',
    '<div role="dialog" class="new">Join Reddit <button>Sign up</button><button>Close</button></div>',
  ],
  [
    'reddit',
    'app',
    '<div class="prompt" data-promoted="app">Better on the app<slot name="view-in-app-button"><span data-part="get-app-btn" role="button">Get the app</span></slot></div>',
  ],
  ['reddit', 'navigation', '<nav><a href="/login">Sign in</a></nav>'],
];
const lanes = [['none'], ['history', history], ['current', current]];
const hashes = {};
function snapshot(file, expected) {
  const bytes = readFileSync(path.join(snapshots, file));
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha.toUpperCase() !== expected) throw new Error('Wrong audited snapshot ' + file);
  hashes[file] = sha;
  return bytes.toString('utf8');
}
const modules = {};
const filters = {};
if (snapshots) {
  modules['/src/core.js'] = snapshot(
    'no-login/src__core.js',
    'A509819EB1A22FA245DF53BABA90FF6D6975BD06D37444F99D774E6D6210E4D7',
  );
  modules['/src/content.js'] = snapshot(
    'no-login/src__content.js',
    '5DACD58AA6CA4A0BF67AB1D5670427A8686F13EB99520A913D0DCD7783DD7D1E',
  );
  modules['/src/utils'] = snapshot(
    'no-login/src__utils.js',
    'D9E476564B849A05F65A941F1A966062E03A60CC3599252E4F635F577816BE33',
  );
  modules['/src/blocker.js'] = snapshot(
    'reddit-sign-in-popup-blocker/src__blocker.js',
    'B8A919A3B1B2502C93A45091C66F8FEB321006C16B651131DB0395853CB7D733',
  );
  // Only parse the reviewed native selector from each independent list. Do
  // not interpret scriptlets, network rules, exceptions or other list syntax.
  const adguard = snapshot(
    'AdguardFilters/AnnoyancesFilter__MobileApp__sections__mobile-app_specific.txt',
    '2136CBEEE4E6BAAD5343328CD4332F94CFACD42FF7CF9F7406A45ECB72605653',
  );
  const assets = snapshot(
    'uAssets/annoyances-others.txt',
    '9BA2029B71C4487350094A67D73E02CEBAF4076C7D49D0CBC823938F4FEF5249',
  );
  for (const [key, source, pattern] of [
    ['adguard-css', adguard, /^reddit\.com##span\[data-part=.*get-app-btn.*\]$/],
    ['ubo-css', assets, /^www\.reddit\.com##div\.prompt:has\(slot.*view-in-app-button.*\)$/],
  ]) {
    const selected = source.split(/\r?\n/).filter((line) => pattern.test(line));
    if (selected.length !== 1) throw new Error('Unexpected rule selection');
    filters[key] = selected[0].split('##')[1];
  }
  lanes.push(['no-login'], ['reddit-script'], ['adguard-css'], ['ubo-css']);
}

const results = [];
for (const [lane, dir] of lanes) {
  const ext = dir ? path.resolve(dir) : null;
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    serviceWorkers: ext ? 'allow' : 'block',
    args: ext ? ['--disable-extensions-except=' + ext, '--load-extension=' + ext] : [],
  });
  try {
    for (const [site, sample, markup] of cases) {
      if (
        (lane === 'no-login' && site !== 'threads') ||
        (lane === 'reddit-script' && site !== 'reddit') ||
        (filters[lane] && sample !== 'app')
      )
        continue;
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.name));
      const url = 'https://www.' + site + '.com/';
      const content =
        site === 'threads'
          ? '<a id="post" href="/@demo/post/test">Public post</a>'
          : '<shreddit-post id="post" permalink="/r/space/comments/demo">Public post</shreddit-post>';
      const body =
        '<!doctype html><style>body{height:2200px}#post{display:block}' +
        (filters[lane] ? filters[lane] + '{display:none!important}' : '') +
        '</style><body><header><a href="/login">Log in</a></header><main>' +
        content +
        '<a id="detail" href="#discussion">Comments</a><video controls muted></video></main><div id="slot">' +
        markup +
        '</div><div id="discussion" style="margin-top:1200px"></div>';
      await page.route('**/*', (route) => {
        const req = route.request().url(),
          u = new URL(req);
        if (req === url) return route.fulfill({ contentType: 'text/html', body });
        if (u.origin + '/' === url && Object.hasOwn(modules, u.pathname))
          return route.fulfill({ contentType: 'text/javascript', body: modules[u.pathname] });
        return route.abort();
      });
      await page.goto(url);
      // A local, silent video track. No network media or device capture.
      await page.evaluate(() => {
        const canvas = document.createElement('canvas'),
          brush = canvas.getContext('2d');
        const video = document.querySelector('video');
        let frame = 0;
        setInterval(() => {
          brush.fillStyle = ++frame % 2 ? '#123456' : '#123457';
          brush.fillRect(0, 0, canvas.width, canvas.height);
        }, 100);
        video.srcObject = canvas.captureStream(10);
        video.play().catch(() => {});
      });
      if (lane === 'no-login') {
        await page.evaluate(() => {
          window.browser = {
            storage: { local: { get: (_, cb) => cb({}), set: () => {} } },
            runtime: { sendMessage: (_, cb) => cb?.({ isActiveTab: true }) },
          };
        });
        await page.addScriptTag({ url: url + 'src/content.js', type: 'module' });
      } else if (lane === 'reddit-script') {
        await page.addScriptTag({ url: url + 'src/blocker.js' });
        await page.evaluate(() => window.RedditLoggedOutUpsellBlocker.install(window));
      }
      await page.waitForTimeout(1800);
      const read = () =>
        page.evaluate(() => {
          const visible = (sel) => !!document.querySelector(sel)?.getClientRects().length;
          return {
            target: visible('#slot > *'),
            action: visible('#slot :is(button,a,[role=button])'),
            post: visible('#post'),
            video: visible('main video'),
            login: visible('header a'),
            form: visible('input[type=password]'),
          };
        });
      const state = await read();
      const start = await page.evaluate(() => document.querySelector('main video')?.currentTime);
      await page.mouse.move(800, 450);
      await page.mouse.wheel(0, 420);
      await page.waitForTimeout(450);
      const interaction = await page.evaluate((start) => {
        const video = document.querySelector('main video');
        return {
          playing: !!video && !video.paused && video.currentTime > start,
          scrolled: scrollY > 50,
        };
      }, start);
      await page.evaluate(() => window.scrollTo(0, 0));
      interaction.loginActionable = await page
        .locator('header a[href="/login"]')
        .click({ trial: true, timeout: 1500 })
        .then(
          () => true,
          () => false,
        );
      interaction.navigated = await page
        .locator('#detail')
        .click({ timeout: 1500 })
        .then(
          () => page.evaluate(() => location.hash === '#discussion' && scrollY > 50),
          () => false,
        );
      await page.evaluate(() => window.scrollTo(0, 0));
      let rollback = null;
      if (ext) {
        const worker =
          context.serviceWorkers()[0] ??
          (await context.waitForEvent('serviceworker', { timeout: 8000 }));
        await worker.evaluate(
          async (site) =>
            globalThis.chrome.storage.local.set({
              'wumen.settings.v2': { schemaVersion: 2, sites: { [site]: { enabled: false } } },
            }),
          site,
        );
        await page.waitForTimeout(600);
        rollback = await read();
        await worker.evaluate(async () => globalThis.chrome.storage.local.clear());
      }
      results.push({
        lane,
        sample,
        browser: context.browser().version(),
        state,
        interaction,
        rollback,
        errors,
      });
      await page.close();
    }
  } finally {
    await context.close();
  }
}
console.info(
  JSON.stringify(
    {
      type: 'offline-synthetic',
      ...(process.env.REPLAY_DIR
        ? { replay: await replay(process.env.REPLAY_DIR, history, current) }
        : {}),
      history: buildEvidence(history),
      current: buildEvidence(current),
      hashes,
      results,
    },
    null,
    2,
  ),
);
if (results.some((r) => r.errors.length)) process.exitCode = 1;
