import type { AdapterDiagnostics } from '@/shared/types';
import { getMessages, type Locale } from '@/shared/i18n';
import { diagnosticLabels } from './labels';

const MAX_ERROR_LENGTH = 240;
const MAX_ERRORS = 20;

export function sanitizeUrl(input: string): string {
  try {
    const url = new URL(input);
    if (!['https:', 'http:'].includes(url.protocol)) return '';
    // Searches, profile slugs and note paths can carry user-supplied data.
    const path = /^\/(?:question\/\d+|[a-z]\/[a-z]|jingxuan|hot|explore|search|zh|)$/u.test(
      url.pathname,
    )
      ? url.pathname
      : '/…';
    return url.origin + path;
  } catch {
    return '';
  }
}

export function sanitizeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message
    .replace(/https?:\/\/\S+/gi, '[url]')
    .replace(/(?:token|cookie|authorization|password|account)\s*[:=].*/gi, '[redacted]')
    .replace(/\s+/g, ' ')
    .slice(0, MAX_ERROR_LENGTH);
}

export function pushError(errors: string[], error: unknown): void {
  if (errors.length >= MAX_ERRORS) {
    return;
  }
  errors.push(sanitizeError(error));
}

export function createEmptyDiagnostics(
  siteId: AdapterDiagnostics['siteId'],
  adapterVersion: string,
  url: string,
): AdapterDiagnostics {
  return {
    siteId,
    adapterVersion,
    running: false,
    observerActive: false,
    lastRunAt: null,
    applyCount: 0,
    ruleStats: [],
    errors: [],
    url: sanitizeUrl(url),
    status: 'running',
    statusReason: null,
    page: { contentDetected: false, loginWallVisible: false, restrictionSignal: null },
    gate: null,
    degradations: [],
    performance: {
      totalRuns: 0,
      selectorScans: 0,
      lastRunMs: 0,
      p50Ms: 0,
      p95Ms: 0,
      maxMs: 0,
      ruleTimings: [],
    },
  };
}

/** Format a report only on explicit request. Keep identifiers and policy tokens
 * stable across languages for maintainers comparing two sanitized reports. */
export function formatDiagnostics(d: AdapterDiagnostics, locale: Locale = 'zh'): string {
  const m = getMessages(locale);
  const labels = diagnosticLabels(locale);
  const t = (zh: string, en: string) => (locale === 'zh' ? zh : en);
  const yesNo = (flag: boolean) => (flag ? m.yes : m.no);
  const status = {
    running: m.running,
    restricted: labels.phase('restricted'),
    error: t('适配器异常', 'Adapter error'),
  };
  const lines = [t('Wumen 诊断信息（已脱敏）', 'Wumen diagnostics (sanitized)')];
  const row = (label: string, value: string | number) => lines.push(`${label}: ${value}`);
  row(m.siteName, d.siteId);
  row(m.adapterVersion, d.adapterVersion);
  row(t('页面', 'Page'), sanitizeUrl(d.url) || m.none);
  const core = d.corePerformance;
  if (core) {
    row(m.pageType, labels.page(core.pageType));
    row(m.contextState, labels.context(core.pageState));
    row(m.gateAllows, yesNo(core.gateAllowed));
  }
  if (d.availability) {
    row(m.pageContent, labels.state(d.availability.state));
    for (const { label, value } of labels.regions(d.availability)) row('  ' + label, value);
  }
  if (d.player) {
    row(t('播放器偏好', 'Player preferences'), yesNo(d.player.enabled));
    row(m.screen, m.playerStates[d.player.immersive]);
    row(m.barrage, m.playerStates[d.player.danmaku]);
  }
  row(m.statusLabel, status[d.status]);
  if (d.statusReason && /^gate:[a-z-]+:[a-z-]+$/.test(d.statusReason))
    row(t('状态原因', 'Reason'), d.statusReason);
  row(m.diagnosticsRunning, yesNo(d.running));
  row(m.diagnosticsObserver, yesNo(d.observerActive));
  row(t('执行次数', 'Runs'), d.applyCount);
  row(m.lastRun, d.lastRunAt ?? m.none);
  row(m.diagnosticsDetected, yesNo(d.page.contentDetected));
  row(t('登录层可见', 'Sign-in prompt visible'), yesNo(d.page.loginWallVisible));
  const gate = d.gate;
  if (gate) {
    row(m.diagnosticsGate, `${labels.gate(gate.gateType)} · ${gate.content} · ${gate.confidence}`);
    row(m.diagnosticsGatePhase, labels.phase(gate.phase));
    row(m.diagnosticsGateReason, `${labels.action(gate.policyAction)} (${gate.policyReason})`);
    row(m.diagnosticsGateView, yesNo(gate.restrictedViewShown));
    row(t('恢复尝试', 'Recovery attempts'), gate.recoveryAttempts);
    if (gate.evidence.length > 0) {
      const tokens = gate.evidence.map((item) => `${item.source}:${item.value}:${item.confidence}`);
      row(t('访问证据', 'Access evidence'), tokens.join(' | '));
    }
    if (gate.userInitiated) row(t('用户主动登录', 'User-initiated sign-in'), m.yes);
  } else row(m.diagnosticsGate, m.notRunning);

  row(m.diagnosticsPerf, `${d.performance.p50Ms}ms / ${d.performance.p95Ms}ms`);
  row(t('规则命中', 'Rule matches'), d.ruleStats.length);
  for (const stat of d.ruleStats) row('  ' + stat.ruleId, stat.matched);
  row(m.diagnosticsDegradations, d.degradations.length);
  for (const item of d.degradations) row('  ' + item.ruleId, item.kind ?? 'safety');
  row(m.diagnosticsErrors, d.errors.length);
  return lines.join('\n');
}
