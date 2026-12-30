import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

// One fresh browser after a connection timeout on the Threads entry.
// Never retry an HTTP response, challenge, action, or partial observation.
export async function sampleEntry(site, sample) {
  const first = await sample();
  if (
    site !== 'threads' ||
    first.blocked !== 'network-or-timeout' ||
    first.http ||
    first.before ||
    first.incomplete
  )
    return first;
  const retry = await sample();
  return { ...retry, firstAttempt: 'network-or-timeout' };
}
export function healthFiles(out, historyDir = out) {
  mkdirSync(out, { recursive: true });
  const prior = path.join(historyDir, 'health.json');
  return {
    history(locale, colorScheme) {
      if (!existsSync(prior)) return [];
      const last = JSON.parse(readFileSync(prior, 'utf8'));
      return last?.locale === locale &&
        last.colorScheme === colorScheme &&
        Array.isArray(last.results)
        ? last.results
        : [];
    },
    save(report) {
      writeFileSync(path.join(out, 'health.json'), JSON.stringify(report, null, 2) + '\n');
    },
  };
}

// Use the requested UI language instead of sending every Chinese locale to zh-cn.
export function metaLocale(locale) {
  if (/^ja(?:-|$)/i.test(locale)) return 'ja';
  if (/^zh-(?:Hant|TW|HK|MO)(?:-|$)/i.test(locale)) return 'zh-tw';
  if (/^zh(?:-|$)/i.test(locale)) return 'zh-cn';
  return 'en';
}

// A public response, an empty page or a missing upsell never proves recovery.
export function assess({
  site,
  staticStatus,
  staticReason,
  incomplete,
  blocked,
  before,
  after,
  runtime,
  scrolled,
  navigated,
  retained,
  restored,
  resumed,
  detail,
}) {
  if (blocked || before?.blocked || after?.blocked || staticStatus === 'BLOCKED')
    return ['BLOCKED', blocked || 'access-check'];
  if (incomplete) return ['UNVERIFIED', 'incomplete-probe'];
  if (!before?.content) return ['UNVERIFIED', 'no-public-content'];
  if (!after || !runtime) return ['UNVERIFIED', 'missing-evidence'];
  if (!runtime.running || runtime.errors) return ['BROKEN', 'adapter-error'];
  if (!after.content) return ['UNVERIFIED', 'content-changed'];
  if (staticStatus === 'DEGRADED') return [staticStatus, staticReason];
  if (runtime.limits?.length) return ['DEGRADED', 'classifier-paused'];
  if (
    (before.loginEntries > 0 && after.loginEntries === 0) ||
    (before.headerLogin && (!after.headerLogin || (resumed && !resumed.headerLogin)))
  )
    return ['DEGRADED', 'login-entry-lost'];
  if (before.playing > 0 && after.playing === 0) return ['UNVERIFIED', 'media-interrupted'];
  if (!before.promo && !before.static?.count) return ['UNVERIFIED', 'no-prompt-observed'];
  if (after.promo && after.focusedForm) return ['UNVERIFIED', 'focused-form-protected'];
  if (after.promo) return ['DEGRADED', 'prompt-remains'];
  if ((site === 'threads' || before.static?.count) && staticStatus !== 'HEALTHY')
    return ['UNVERIFIED', staticReason ?? 'static-check-required'];
  if (!runtime.matches && !runtime.staticMatches) return ['UNVERIFIED', 'no-rule-evidence'];
  if (!after.interactive) return ['DEGRADED', 'content-obstructed'];
  if (
    !retained ||
    !restored?.content ||
    !resumed?.content ||
    !detail?.content ||
    !detail.interactive
  )
    return ['UNVERIFIED', 'missing-interaction-or-rollback'];
  if (restored.marked || restored.promo < before.promo || resumed.promo || !resumed.interactive)
    return ['DEGRADED', 'rollback-or-resume'];
  if (!scrolled || !navigated) return ['UNVERIFIED', 'interaction-incomplete'];
  return ['HEALTHY', 'prompt-removed-scroll-and-link-verified'];
}

export function promptMatches(stats) {
  return stats
    .filter((r) =>
      /-(?:(?:company|post)-(?:invitation|app)|signup-invitation|login-dialog|promotion-card|app-download|login(?:-|$)|app-prompt)/.test(
        r.ruleId,
      ),
    )
    .reduce((n, r) => n + r.matched, 0);
}
