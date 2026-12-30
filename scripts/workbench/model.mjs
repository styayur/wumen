import { originalSites, inspectCases } from '../acceptance-evidence.mjs';
import { fresh } from '../release-provenance.mjs';
import { targets } from '../public-targets.mjs';
import { isDeepStrictEqual } from 'node:util';
import { sha256 } from '../github-artifact.mjs';

export const owner = 'styayur';
export const modes = ['manual', 'signed-in'];
export function scopeFor(support) {
  return [
    ...new Set([
      ...originalSites,
      ...Object.keys(support).filter((id) => support[id] === 'stable'),
    ]),
  ];
}
export function checks(site, mode) {
  if (mode === 'signed-in')
    return ['authorized', 'nativeLogin', 'sessionRetained', 'noCredentialAccess', 'logout'];
  return [
    'anonymous',
    'scroll',
    'search',
    'detail',
    'keyboard',
    'restore',
    'restriction',
    'nativeLogin',
    ...(['douyin', 'bilibili'].includes(site)
      ? ['playback', 'swap', 'fullscreen', 'preferences']
      : []),
  ];
}
export function binding(id) {
  return sha256(JSON.stringify(id));
}
export const newState = (id) => ({ binding: binding(id), rows: {}, observations: {} });
export function assertRow(id, site, mode) {
  if (!id.scope.includes(site) || !modes.includes(mode)) throw Error('invalid');
}
export function current(row, now = Date.now()) {
  return (
    row &&
    fresh(row.startedAt, now) &&
    fresh(row.measuredAt, now) &&
    row.startedAt <= row.measuredAt
  );
}
export function record(id, state, input, opened, now = new Date().toISOString()) {
  const { site, mode, decision } = input;
  assertRow(id, site, mode);
  if (state.binding !== binding(id) || !['PASS', 'SKIP', 'FAIL', 'RETRY'].includes(decision))
    throw Error('invalid');
  const key = site + '/' + mode;
  if (decision === 'RETRY') {
    delete state.rows[key];
    return;
  }
  let row = { site, mode, outcome: decision, startedAt: now, measuredAt: now };
  if (decision === 'PASS') {
    if (
      input.confirm !== true ||
      opened?.key !== key ||
      !fresh(opened.startedAt, Date.parse(now)) ||
      !opened.browser ||
      !isDeepStrictEqual(input.answers, checks(site, mode))
    )
      throw Error('unconfirmed');
    row = { ...row, browser: opened.browser, startedAt: opened.startedAt, answers: input.answers };
  }
  state.rows[key] = row;
}
export function report(id, state, mode, now = Date.now()) {
  if (state.binding !== binding(id) || !modes.includes(mode)) throw Error('invalid');
  const cases = id.scope.map((site) => {
    const r = state.rows[site + '/' + mode],
      fields = checks(site, mode);
    if (
      !current(r, now) ||
      r.site !== site ||
      r.mode !== mode ||
      r.outcome !== 'PASS' ||
      !isDeepStrictEqual(r.answers, fields)
    )
      throw Error('incomplete');
    return {
      site,
      host: targets[site][0],
      browser: r.browser,
      measuredAt: r.measuredAt,
      outcome: r.outcome,
      ...Object.fromEntries(fields.map((k) => [k, true])),
    };
  });
  const measuredAt = cases
    .map((c) => c.measuredAt)
    .sort()
    .at(-1);
  const result = {
    commit: id.commit,
    buildSha256: id.buildSha256,
    reviewer: owner,
    measuredAt,
    cases,
  };
  inspectCases(
    result,
    id.scope,
    mode === 'signed-in',
    { ...id, measuredAt: new Date(now).toISOString() },
    owner,
  );
  return result;
}
export function textReport(id, state, status, now = Date.now()) {
  const labels = { PASS: '本人已确认', FAIL: '未通过', SKIP: '跳过' };
  const rows = id.scope.map((site) => {
    const cells = modes.map((mode) => {
      const r = state.rows[site + '/' + mode];
      return !r ? '待核验' : !current(r, now) ? '已过期' : labels[r.outcome];
    });
    const o = state.observations[site];
    return (
      '| ' +
      [
        site,
        ...cells,
        o
          ? [o.entry, o.scroll, o.detail, o.restore]
              .map((t) => (t === true ? '✓' : t === false ? '×' : '—'))
              .join(' / ')
          : '未测',
      ].join(' | ') +
      ' |'
    );
  });
  return [
    '# Wumen 本人验收进度',
    '',
    id.version + ' · ' + id.commit,
    '',
    'Chromium SHA-256 ' + id.buildSha256,
    '',
    'Firefox SHA-256 ' + id.firefoxSha256,
    '',
    '导出于 ' + new Date(now).toISOString(),
    '',
    '| 站点 | 匿名 | 登录 | 独立自动观察（入口 / 滚动 / 详情 / 返回） |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    '自动观察使用单独的空白配置。只有本人逐项核对并提交后才计入人工结果。',
    '',
    '## 待解决',
    '',
    ...status.map((t) => '- ' + t),
    '',
  ].join('\n');
}
