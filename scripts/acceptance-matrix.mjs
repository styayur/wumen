import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { locales, support } from './release-readiness.mjs';
import { buildEvidence } from './build-evidence.mjs';
import { targets } from './public-targets.mjs';

const core = ['login-wall', 'ads', 'app-prompt', 'copy'];
export const capabilities = Object.fromEntries(
  Object.keys(support).map((id) => [
    id,
    {
      zhihu: core,
      xiaohongshu: core,
      weibo: core,
      rednote: core,
      douyin: ['login-wall', 'ads', 'app-prompt', 'video', 'player'],
      bilibili: [...core, 'video', 'live'],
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
                        level: 'experimental',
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
  writeFileSync(path.join(root, 'coverage.json'), JSON.stringify(data, null, 2) + '\n');
  console.info(
    data.rows.filter((r) => r.evidence.length).length,
    'sampled page contexts of',
    data.rows.length,
  );
}
