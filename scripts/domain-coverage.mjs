// Browser redirects can differ from HTTP-only redirects. Report destination
// coverage without storing URLs, query parameters or any page content.
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { targets } from './public-targets.mjs';
const dir = process.env.HEALTH_OUT || '.cache/health';
mkdirSync(dir, { recursive: true });
const extension = process.env.EXTENSION || '.output/chrome-mv3';
const manifest = JSON.parse(readFileSync(path.join(extension, 'manifest.json'), 'utf8'));
const allowed = (host) =>
  ['*', 'https'].some((s) => {
    const pattern = s + '://' + host + '/*';
    return (
      manifest.host_permissions.includes(pattern) &&
      manifest.content_scripts.some((c) => c.matches.includes(pattern))
    );
  });
for (const [site, [target]] of Object.entries(targets)) {
  if (!allowed(new URL('https://' + target).hostname))
    throw new Error('Uncovered public target ' + site);
}
const browser = await chromium.launch({ channel: 'chromium', headless: true });
const rows = [];
try {
  for (const address of [
    'https://m.facebook.com/NASA/',
    'https://linkedin.com/company/nasa/',
    'https://threads.net/',
    'https://threads.com/',
    'https://www.threads.net/',
    'https://www.weibo.com/',
    'https://old.reddit.com/r/space/',
    'https://m.youtube.com/',
    'https://www.x.com/NASA',
    'https://instagram.com/instagram/',
  ]) {
    const p = await browser.newPage({ locale: 'en-US' });
    const row = { input: new URL(address).hostname };
    try {
      const res = await p.goto(address, { waitUntil: 'domcontentloaded', timeout: 19000 });
      await p.waitForTimeout(3900);
      const dest = new URL(p.url());
      row.status = res?.status();
      row.destination = dest.hostname;
      row.covered = dest.protocol === 'https:' && allowed(dest.hostname);
      row.publicContent = await p
        .locator('article,[role=article],a[href*="/post/"],main .description__text')
        .count();
      row.verification =
        /login|auth|passport|challenge|checkpoint|captcha/.test(dest.pathname) ||
        /^(?:passport|accounts|auth)\./.test(dest.hostname);
      row.statusLabel =
        !row.status || row.status >= 400 || row.verification
          ? 'BLOCKED'
          : row.covered
            ? 'COVERED'
            : row.publicContent
              ? 'REVIEW'
              : 'UNVERIFIED';
    } catch {
      row.statusLabel = 'BLOCKED';
    } finally {
      await p.close();
    }
    rows.push(row);
    if (row.statusLabel === 'REVIEW')
      console.warn('::warning::Review public destination for ' + row.input);
    writeFileSync(path.join(dir, 'domains.json'), JSON.stringify(rows, null, 2) + '\n');
  }
} finally {
  await browser.close();
}
console.info(
  'Checked ' +
    Object.keys(targets).length +
    ' declared targets and ' +
    rows.length +
    ' alternate entry points',
);
