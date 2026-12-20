import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { targets } from './public-targets.mjs';
import { assess } from './health-status.mjs';
import { promotionGate } from './promotion-probe.mjs';

export const locales = ['en-US', 'zh-CN', 'zh-TW', 'ja-JP'];
const languages = {
  'en-US': /^en(?:-|$)/i,
  'zh-CN': /^zh-(?:cn|hans)(?:-|$)/i,
  'zh-TW': /^zh-(?:tw|hant)(?:-|$)/i,
  'ja-JP': /^ja(?:-|$)/i,
};
export function readReport(root, locale) {
  const file = path.join(root, locale === 'en-US' ? '' : locale, 'health.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}
export function scriptHash(dir) {
  return createHash('sha256')
    .update(readFileSync(path.join(dir, 'content-scripts/wumen.js')))
    .digest('hex');
}
export function review(
  report,
  locale,
  hash,
  now = Date.now(),
  sites = locale === 'en-US' ? Object.keys(targets) : ['threads', 'instagram'],
) {
  const issues = [];
  if (!report || !Array.isArray(report.results) || report.locale !== locale || !report.browser)
    return [locale + ' missing-report'];
  if (!hash || report.hash !== hash) issues.push(locale + ' different-content-script');
  const age = now - Date.parse(report.measuredAt);
  if (!(age >= 0 && age <= 7 * 86400000)) issues.push(locale + ' stale-or-invalid-time');
  if (!['light', 'dark'].includes(report.colorScheme)) issues.push(locale + ' missing-theme');
  for (const site of sites) {
    const entries = report.results.filter((r) => r.site === site);
    const r = entries[0];
    const key = locale + ' ' + site + ' ';
    if (entries.length !== 1 || r.host !== targets[site][0]) {
      issues.push(key + 'missing-duplicate-or-wrong-target');
      continue;
    }
    const [status, reason] = promotionGate(r);
    const [overall, why] = assess({ ...r, staticStatus: status, staticReason: reason });
    if (!(r.http >= 200 && r.http < 300) || r.status !== 'HEALTHY' || overall !== 'HEALTHY')
      issues.push(key + 'site ' + overall + ' ' + why);
    if (status !== 'HEALTHY' || r.staticStatus !== 'HEALTHY')
      issues.push(key + 'static ' + status + ' ' + reason);
    if (['threads', 'instagram'].includes(site) && !languages[locale].test(r.after?.lang ?? ''))
      issues.push(key + 'page-language-unconfirmed');
  }
  return issues;
}
export function readiness(
  root = process.env.HEALTH_OUT || '.cache/health',
  dir = process.env.EXTENSION || '.output/chrome-mv3',
) {
  const hash = scriptHash(dir);
  const reports = locales.map((l) => readReport(root, l));
  const issues = reports.flatMap((r, i) => review(r, locales[i], hash));
  const isolated = readReport(path.join(root, 'isolated'), 'en-US');
  const standalone = isolated?.results?.find((r) => r.site === 'threads');
  issues.push(
    ...review(isolated, 'zh-CN', hash, Date.now(), ['threads']).map((issue) => 'isolated ' + issue),
  );
  if (
    !standalone?.isolated ||
    !standalone.before?.interactive ||
    standalone.before.dialogs !== 0 ||
    standalone.before.promo !== 0 ||
    standalone.runtime?.matches !== 0 ||
    standalone.before.static?.own !== 0
  )
    issues.push('missing unobstructed Threads control');
  if (new Set(reports.map((r) => r?.colorScheme).filter(Boolean)).size < 2)
    issues.push('missing light or dark preference');
  return { hash, staticGate: issues.length ? 'BLOCKED' : 'PASS', issues };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.env.HEALTH_OUT || '.cache/health';
  const result = readiness(root);
  mkdirSync(root, { recursive: true });
  writeFileSync(path.join(root, 'readiness.json'), JSON.stringify(result, null, 2) + '\n');
  console.info(result.staticGate, result.issues.length, 'site evidence issues');
  if (result.issues.length && !process.argv.includes('--report')) process.exitCode = 1;
}
