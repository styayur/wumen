import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { locales, support } from './release-readiness.mjs';
import { buildEvidence } from './build-evidence.mjs';
import { targets } from './public-targets.mjs';
import { actions, browsers } from './acceptance-evidence.mjs';

export function featureSupport(root, data) {
  const get = (file) => {
    const p = path.join(root, file);
    return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
  };
  const native = browsers.map((b) => get('native-' + b + '.json'));
  const health = get('health.json');
  const logins = get('anonymous-login.json');
  const bili = get('bili-entry.json');
  return Object.entries(capabilities).map(([site, features]) => {
    const row =
      health?.buildSha256 === data.build.buildSha256
        ? health?.results.find((r) => r.site === site)
        : null;
    const evidence = data.rows.filter(
      (r) => r.site === site && r.page === 'entry' && r.evidence.length,
    );
    const signedOut =
      site === 'bilibili'
        ? bili
            ?.filter(
              (r) =>
                r.buildSha256 === data.build.buildSha256 &&
                r.clicked &&
                r.fieldsAfterIntent > 0 &&
                r.status === 'PASS',
            )
            .map((r) => r.locale)
        : logins?.buildSha256 === data.build.buildSha256
          ? logins.results
              .filter((r) => r.site === site && r.status === 'PASS' && r.clicked && r.fields > 0)
              .map((r) => r.locale)
          : [];
    return {
      site,
      tier: support[site],
      features,
      anonymous: {
        status: row?.status ?? 'NOT_TESTED',
        reason: row?.reason,
        loginOpened: signedOut ?? [],
        scroll: row?.scrolled ?? null,
        detail: row?.navigated ?? null,
        interactive: row?.after?.interactive ?? null,
      },
      promotion: {
        status: row?.staticStatus ?? 'NOT_TESTED',
        reason: row?.staticReason,
        hits: row?.runtime?.features ?? null,
      },
      signedIn: 'REQUIRES_AUTHORIZED_REVIEW',
      nativeOffline: Object.fromEntries(
        browsers.map((b, i) => {
          const r = native[i],
            v = r?.results.find((x) => x.site === site);
          const build = b === 'firefox' ? data.firefox : data.build;
          return [
            b,
            !r || !build || r.channel !== b || r.buildSha256 !== build.buildSha256 || !v
              ? 'NOT_TESTED'
              : !v.failure &&
                  v.errors === 0 &&
                  actions.every((k) => v[k]) &&
                  (b === 'firefox' || (v.paused && v.resumed))
                ? 'PASS'
                : 'INCOMPLETE_OR_FAILED',
          ];
        }),
      ),
      entries: evidence.map((r) => ({
        browser: r.browser,
        requestedLocale: r.locale,
        viewport: r.viewport,
        observations: r.evidence.map((v) => ({
          status: v.status,
          reason: v.reason,
          actualLanguage: v.observed?.lang ?? null,
          loginEntries: v.observed?.entries ?? null,
        })),
      })),
    };
  });
}

const core = ['login-wall', 'ads', 'app-prompt', 'copy'];
export const capabilities = Object.fromEntries(
  Object.keys(support).map((id) => [
    id,
    {
      zhihu: [...core, 'continuity'],
      tiktok: ['login-wall', 'app-prompt', 'continuity'],
      youtube: ['login-wall', 'app-prompt', 'continuity'],
      xiaohongshu: core,
      weibo: core,
      rednote: core,
      douyin: ['login-wall', 'ads', 'app-prompt', 'video', 'player', 'continuity'],
      bilibili: [...core, 'video', 'live', 'continuity'],
    }[id] ?? ['login-wall', 'app-prompt'],
  ]),
);

export function matrix(reports, build, firefox) {
  const rows = [];
  for (const [site, features] of Object.entries(capabilities)) {
    for (const browser of ['chromium', 'chrome', 'msedge', 'firefox']) {
      for (const locale of locales)
        for (const viewport of ['desktop', 'compact']) {
          const same = reports.filter(
            (r) =>
              r.locale === locale &&
              !!r.buildSha256 &&
              r.buildSha256 === (browser === 'firefox' ? firefox : build)?.buildSha256 &&
              r.viewport?.width === (viewport === 'desktop' ? 1280 : 820) &&
              r.viewport?.height === (viewport === 'desktop' ? 850 : 900) &&
              r.browser &&
              (r.channel ?? 'chromium') === browser,
          );
          const probes = same.flatMap((r) =>
            r.results
              .filter((v) => v.site === site && v.host === targets[site][0])
              .map((v) => ({ r, v })),
          );
          for (const page of ['entry', 'detail']) {
            const evidence = probes.flatMap(({ r, v }) =>
              page === 'detail' && (!v.detail || r.kind === 'entry-only')
                ? []
                : [
                    {
                      time: v.at ?? r.measuredAt,
                      kind: r.kind ?? 'health',
                      buildSha256: r.buildSha256,
                      ...(v.observed ? { observed: v.observed, entryHit: v.entryHit } : {}),
                      version: r.browser,
                      status:
                        page === 'entry' ? v.status : v.navigated ? 'NAVIGATED' : 'UNVERIFIED',
                      reason: v.reason,
                      features: features.map((feature) => ({
                        feature,
                        level: feature === 'continuity' ? 'experimental' : support[site],
                        hits: page === 'entry' ? (v.runtime?.features?.[feature] ?? null) : null,
                      })),
                    },
                  ],
            );
            rows.push({
              site,
              tier: support[site],
              browser,
              locale,
              viewport,
              page,
              status: evidence.length ? 'SAMPLED' : 'NOT_TESTED',
              evidence,
            });
          }
        }
    }
  }
  return { runtime: 'development', build, firefox, capabilities, rows };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [root = '.cache/health', ext = '.output/chrome-mv3', ff] = process.argv.slice(2);
  const files = ['', 'compact'].flatMap((prefix) =>
    locales.map((l) => path.join(root, prefix, l === 'en-US' ? '' : l, 'health.json')),
  );
  for (const channel of ['chromium', 'chrome', 'msedge', 'firefox'])
    for (const width of ['820', '1280'])
      for (const locale of locales)
        files.push(path.join(root, 'entries', channel, width, locale, 'health.json'));
  const data = matrix(
    files.filter((f) => existsSync(f)).map((f) => JSON.parse(readFileSync(f, 'utf8'))),
    buildEvidence(ext),
    ff ? buildEvidence(ff) : undefined,
  );
  writeFileSync(
    path.join(root, 'feature-support.json'),
    JSON.stringify(featureSupport(root, data), null, 2) + '\n',
  );
  writeFileSync(path.join(root, 'coverage.json'), JSON.stringify(data, null, 2) + '\n');
  console.info(
    data.rows.filter((r) => r.evidence.length).length,
    'sampled page contexts of',
    data.rows.length,
  );
}
