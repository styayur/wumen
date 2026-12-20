import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const firefox = process.argv.includes('--firefox');
const outputDir =
  process.env.WUMEN_AUDIT_DIR || path.join(root, '.output', firefox ? 'firefox-mv3' : 'chrome-mv3');
const manifestPath = path.join(outputDir, 'manifest.json');

const SUPPORTED_ORIGINS = new Set([
  '*://www.zhihu.com/*',
  '*://zhuanlan.zhihu.com/*',
  '*://www.xiaohongshu.com/*',
  '*://www.douyin.com/*',
  '*://www.bilibili.com/*',
  '*://space.bilibili.com/*',
  '*://live.bilibili.com/*',
  '*://t.bilibili.com/*',
  '*://search.bilibili.com/*',
  '*://weibo.com/*',
  '*://s.weibo.com/*',
  'https://rednote.com/*',
  'https://www.rednote.com/*',
  'https://www.threads.com/*',
  'https://www.instagram.com/*',
  'https://www.reddit.com/*',
  'https://x.com/*',
  'https://www.facebook.com/*',
  'https://www.pinterest.com/*',
  'https://www.quora.com/*',
  'https://www.tiktok.com/*',
  'https://www.linkedin.com/*',
  'https://www.youtube.com/*',
  'https://medium.com/*',
]);
const REQUIRED_PERMISSIONS = new Set(['storage', 'activeTab', 'scripting']);
const CONTENT_SCRIPT_FILE = 'content-scripts/wumen.js';

function fail(message) {
  console.error(`manifest audit failed: ${message}`);
  process.exit(1);
}

if (!existsSync(manifestPath)) {
  fail('missing .output/chrome-mv3/manifest.json; run pnpm build first');
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

if (manifest.manifest_version !== 3) {
  fail(`expected manifest_version 3, got ${manifest.manifest_version}`);
}

const permissions = manifest.permissions ?? [];
if (
  !Array.isArray(permissions) ||
  new Set(permissions).size !== REQUIRED_PERMISSIONS.size ||
  permissions.length !== REQUIRED_PERMISSIONS.size ||
  permissions.some((permission) => !REQUIRED_PERMISSIONS.has(permission))
) {
  fail(`unexpected permissions: ${JSON.stringify(permissions)}`);
}

if ((manifest.optional_permissions ?? []).length > 0) {
  fail('optional_permissions must not ship');
}
if ((manifest.optional_host_permissions ?? []).length > 0) {
  fail('optional_host_permissions must not ship');
}
if ((manifest.web_accessible_resources ?? []).length > 0) {
  fail('web_accessible_resources must not ship');
}
if (manifest.externally_connectable) {
  fail('externally_connectable must not ship');
}

function checkOrigins(entries, label) {
  if (!Array.isArray(entries) || entries.length !== SUPPORTED_ORIGINS.size) {
    fail(`${label} must declare exactly the reviewed supported origins`);
  }
  const seen = new Set();
  for (const origin of entries) {
    if (typeof origin !== 'string' || !SUPPORTED_ORIGINS.has(origin)) {
      fail(`${label} contains an unsupported origin: ${JSON.stringify(origin)}`);
    }
    if (seen.has(origin)) {
      fail(`${label} contains a duplicate origin: ${origin}`);
    }
    seen.add(origin);
  }
}

checkOrigins(manifest.host_permissions ?? [], 'host_permissions');

const contentScripts = manifest.content_scripts ?? [];
if (contentScripts.length === 0) {
  fail('static content_scripts are missing (install-and-enhance requires them)');
}
if (contentScripts.length !== 1) {
  fail(`expected one static content script entry, got ${contentScripts.length}`);
}

const [script] = contentScripts;
checkOrigins(script.matches ?? [], 'content_scripts.matches');
if (script.run_at !== 'document_start') {
  fail(`content script must run at document_start, got ${script.run_at}`);
}
if (script.all_frames !== false && script.all_frames !== undefined) {
  fail('content script must not run in all frames');
}
if (script.world !== undefined && script.world !== 'ISOLATED') {
  fail(`content script must stay in the isolated world, got ${script.world}`);
}
if ((script.css ?? []).length > 0) {
  fail('content script CSS must not ship');
}
if (!Array.isArray(script.js) || script.js.length !== 1 || script.js[0] !== CONTENT_SCRIPT_FILE) {
  fail(`unexpected content script bundle: ${JSON.stringify(script.js)}`);
}

if (firefox) {
  const gecko = manifest.browser_specific_settings?.gecko;
  if (
    !gecko?.id ||
    JSON.stringify(gecko.data_collection_permissions) !== JSON.stringify({ required: ['none'] }) ||
    JSON.stringify(manifest.background) !== JSON.stringify({ scripts: ['background.js'] })
  )
    fail('unexpected Firefox MV3 configuration');
} else if (manifest.background?.service_worker !== 'background.js') {
  fail('MV3 background service worker is missing');
}
if (!firefox && manifest.background?.scripts) {
  fail('MV3 background must not use background.scripts');
}

const serialized = JSON.stringify(manifest);
if (/all_urls|<all_urls>/.test(serialized)) {
  fail('all_urls must never ship');
}

const files = readdirSync(outputDir, { recursive: true })
  .filter((entry) => typeof entry === 'string' && entry.endsWith('.js'))
  .map((entry) => path.join(outputDir, entry));

for (const file of files) {
  if (!existsSync(file)) {
    fail(`missing built file: ${file}`);
  }
  const source = readFileSync(file, 'utf8');
  if (source.includes('wumen:e2e-simulate-permission-removal')) {
    fail(`E2E-only message leaked into ${path.relative(outputDir, file)}`);
  }
  if (/importScripts\(\s*['"]https?:/i.test(source)) {
    fail(`remote code import leaked into ${path.relative(outputDir, file)}`);
  }
  if (/<script[^>]+src\s*=\s*['"]https?:/i.test(source)) {
    fail(`remote script tag leaked into ${path.relative(outputDir, file)}`);
  }
}

console.info('production manifest audit passed');
