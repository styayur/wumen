import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { locales, readReport, review, scriptHash } from './release-readiness.mjs';
import { promotionGate } from './promotion-probe.mjs';

// Only a repeatable regression on the known public Threads layout may
// propose reverting the last change to the reviewed static classifier.
export function regression(report, hash, now = Date.now()) {
  if (
    !report ||
    !hash ||
    report.hash !== hash ||
    report.locale !== 'en-US' ||
    report.colorScheme !== 'light' ||
    !report.browser ||
    !Array.isArray(report.results)
  )
    return false;
  const age = now - Date.parse(report.measuredAt);
  if (!(age >= 0 && age < 3600000)) return false;
  const rows = report.results.filter((r) => r.site === 'threads');
  const row = rows[0];
  if (
    rows.length !== 1 ||
    row.host !== 'www.threads.com/' ||
    row.http !== 200 ||
    row.status !== 'DEGRADED' ||
    row.staticStatus !== 'DEGRADED' ||
    row.reason !== 'static-promotion-remains' ||
    promotionGate(row)[1] !== row.reason
  )
    return false;
  return !!(
    row.before.static.card &&
    row.after.static.card &&
    row.resumed?.static?.card &&
    row.restored?.static?.card &&
    row.before.static.rail > 0 &&
    row.after.static.rail > 0 &&
    row.after.lang === 'en' &&
    row.retained &&
    row.after.interactive &&
    !row.after.focusedForm &&
    !row.after.promo &&
    row.scrolled &&
    row.navigated &&
    row.detail?.interactive &&
    !row.detail.promo
  );
}
export function eligible(previous, current, hash, now = Date.now()) {
  return !!(
    previous &&
    previous.hash !== hash &&
    previous.colorScheme === 'light' &&
    review(previous, 'en-US', previous.hash, now, ['threads']).length === 0 &&
    Date.parse(previous.measuredAt) < Date.parse(current?.measuredAt) &&
    regression(current, hash, now)
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const hash = scriptHash('.output/chrome-mv3');
  const first = readReport('.cache/health', 'en-US');
  const prior = readReport('.cache/prior-health', 'en-US');
  const mode = process.argv[2];
  let pass = false;
  if (mode === 'plan') pass = eligible(prior, first, hash);
  else if (mode === 'confirm') {
    const repeat = readReport('.cache/repeat', 'en-US');
    pass =
      eligible(prior, first, hash) &&
      regression(repeat, hash) &&
      Date.parse(repeat.measuredAt) > Date.parse(first.measuredAt);
  } else if (mode === 'validate') {
    pass =
      hash !== first?.hash &&
      eligible(prior, first, first?.hash) &&
      locales.every(
        (locale) =>
          review(readReport('.cache/repair', locale), locale, hash, Date.now(), ['threads'])
            .length === 0,
      );
  } else throw new Error('Expected plan, confirm or validate');
  console.info(pass ? 'true' : 'false');
  if (mode === 'validate' && !pass) process.exitCode = 1;
}
