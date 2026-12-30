import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  checks,
  record,
  report,
  modes,
  current,
  assertRow,
  binding,
  newState,
  textReport,
} from './model.mjs';
import { identify, root, inventory, prepare, findReceipt, json } from './evidence.mjs';
import { observe, openHuman, pages } from './browser.mjs';

const url = new URL('./index.html', import.meta.url).href;
const allowed = new Set(
  ['index.html', 'ui.js', 'style.css'].map((n) => new URL(n, import.meta.url).href),
);
function store(file, body) {
  const tmp = file + '.' + process.pid + '.tmp';
  writeFileSync(tmp, body);
  renameSync(tmp, file);
}
export async function start({ headless = false, preview = false } = {}) {
  const id = identify();
  const area = resolve('.cache', preview ? 'workbench-ui' : 'workbench', binding(id));
  mkdirSync(area, { recursive: true });
  const file = join(area, 'progress.json');
  const load = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : newState(id));
  const state = preview ? newState(id) : load();
  if (state.binding !== binding(id)) throw Error('invalid');
  let last = JSON.stringify(state);
  const ui = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless,
    viewport: headless ? { width: 1120, height: 790 } : null,
    args: ['--window-size=1130,850', '--disable-sync', '--disable-background-networking'],
  });
  const page = ui.pages()[0] || (await ui.newPage());
  const browser = 'Chromium ' + ui.browser().version();
  let locked = false,
    opened,
    child,
    receipt,
    verified = false,
    notice;
  function save() {
    if (preview) return;
    if (last !== JSON.stringify(load())) throw Error('conflict');
    store(file, json(state));
    last = JSON.stringify(state);
    for (const mode of modes) {
      let result;
      try {
        result = report(id, state, mode);
      } catch {
        const invalid = join(area, mode + '.json');
        if (existsSync(invalid))
          renameSync(invalid, join(area, mode + '-superseded-' + Date.now() + '.json'));
        continue;
      }
      store(join(area, mode + '.json'), json(result));
    }
  }
  function snapshot() {
    const issues = inventory(id);
    const human = id.scope
      .flatMap((site) => modes.map((mode) => site + '/' + mode))
      .filter((key) => {
        const row = state.rows[key];
        return !current(row) || row.outcome !== 'PASS';
      });
    const rows = Object.fromEntries(
      Object.entries(state.rows).map(([key, r]) => [key, current(r) ? r.outcome : 'expired']),
    );
    return {
      id,
      area,
      issues,
      human,
      observations: state.observations,
      rows,
      browser,
      notice,
      preview,
      receipt,
      verified,
      opened: opened?.key,
      active: !!child,
      fields: Object.fromEntries(
        id.scope.flatMap((s) => modes.map((m) => [s + '/' + m, checks(s, m)])),
      ),
      pages: Object.fromEntries(id.scope.map((s) => [s, pages(s)])),
    };
  }
  async function run(input) {
    if (!input || typeof input.action !== 'string') throw Error('invalid');
    const { site, mode, action } = input;
    if (action === 'active') return !!child;
    if (action === 'status') return snapshot();
    if (locked) throw Error('busy');
    locked = true;
    try {
      if (binding(identify()) !== binding(id)) throw Error('build');
      if (wholePageStateChanged()) throw Error('conflict');
      if (action === 'export') {
        const s = snapshot();
        store(
          join(area, 'review.zh-CN.md'),
          textReport(id, state, [
            ...s.human,
            ...s.issues,
            ...(!verified ? ['尚未完成清单与本人回执核验'] : []),
          ]),
        );
      } else if (action === 'prepare' || action === 'receipt') {
        if (preview) throw Error('invalid');
        if (action === 'prepare') {
          mkdirSync(root, { recursive: true });
          receipt = prepare(id, state);
        } else {
          if (!receipt) throw Error('blocked');
          verified = findReceipt(id);
        }
      } else {
        assertRow(id, site, mode);
        const key = site + '/' + mode;
        if (action === 'probe') {
          if (preview) throw Error('invalid');
          state.observations[site] = await observe(site);
          save();
        } else if (action === 'open') {
          if (child) throw Error('open');
          if (preview || headless || (mode === 'signed-in' && input.authorized !== true))
            throw Error('invalid');
          notice = undefined;
          opened = undefined;
          const startedAt = new Date().toISOString();
          child = await openHuman(site, (result) => {
            child = undefined;
            if (result !== 'closed') {
              notice = result;
              opened = undefined;
            }
          });
          opened = { key, browser, startedAt };
        } else if (action === 'judge') {
          if (receipt || preview || existsSync(join(root, 'acceptance.json')))
            throw Error('sealed');
          if (child) throw Error('close');
          record(id, state, input, opened);
          if (opened?.key === key) opened = undefined;
          save();
        } else throw Error('invalid');
      }
      return snapshot();
    } finally {
      locked = false;
    }
  }
  function wholePageStateChanged() {
    return !preview && last !== JSON.stringify(load());
  }
  await ui.route('**/*', (route) =>
    allowed.has(route.request().url()) ? route.continue() : route.abort(),
  );
  await page.exposeBinding('wumenReview', async ({ frame }, input) => {
    if (frame !== page.mainFrame() || frame.url() !== url) return { error: 'invalid' };
    try {
      return await run(input);
    } catch (err) {
      const known = [
        'busy',
        'invalid',
        'unconfirmed',
        'conflict',
        'browser',
        'main',
        'open',
        'close',
        'expired',
        'build',
        'blocked',
        'sites',
        'ci',
        'network',
        'soak',
        'sealed',
        'incomplete',
      ];
      return { error: known.includes(err.message) ? err.message : 'verification' };
    }
  });
  page.on('close', () => {
    void ui.close().catch(() => {});
  });
  await page.goto(url);
  return { ui, page };
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
  start().catch(() => {
    console.error(
      'Cannot start Wumen. Check both production builds and the installed Playwright Chromium.',
    );
    process.exitCode = 1;
  });
}
