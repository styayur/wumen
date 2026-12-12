import type { AdapterDiagnostics } from '@/shared/types';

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

function gateLines(diagnostics: AdapterDiagnostics): string[] {
  const gate = diagnostics.gate;
  if (!gate) {
    return ['访问判断: 未运行'];
  }
  const lines = [
    `访问判断: ${gate.gateType} · 内容: ${gate.content} · 置信度: ${gate.confidence}`,
    `访问状态: ${gate.phase} · 策略: ${gate.policyAction} (${gate.policyReason})`,
    `受限视图: ${gate.restrictedViewShown ? '已显示' : '未显示'} · 恢复尝试: ${gate.recoveryAttempts}`,
  ];
  if (gate.evidence.length > 0) {
    const tokens = gate.evidence
      .map((item) => `${item.source}:${item.value}:${item.confidence}`)
      .join(' | ');
    lines.push(`访问证据: ${tokens}`);
  }
  if (gate.userInitiated) {
    lines.push('用户主动登录: 是');
  }
  return lines;
}

export function formatDiagnostics(diagnostics: AdapterDiagnostics): string {
  const statusLabels: Record<AdapterDiagnostics['status'], string> = {
    running: '运行中',
    restricted: '网站仍要求登录或受限',
    error: '适配器异常',
  };
  const lines = [
    'Wumen 诊断信息（已脱敏）',
    `站点: ${diagnostics.siteId}`,
    `适配器版本: ${diagnostics.adapterVersion}`,
    `页面: ${sanitizeUrl(diagnostics.url) || 'unknown'}`,
    diagnostics.corePerformance
      ? `上下文 ${diagnostics.corePerformance.pageType} · ${diagnostics.corePerformance.pageState} · Gate ${diagnostics.corePerformance.gateAllowed ? '允许' : '保护中'}`
      : null,
    diagnostics.player
      ? `播放器 ${diagnostics.player.enabled ? '开启' : '关闭'} · 清屏 ${diagnostics.player.immersive} · 弹幕 ${diagnostics.player.danmaku}`
      : null,
    `状态: ${statusLabels[diagnostics.status]}`,
    diagnostics.statusReason?.startsWith('gate:') ? `状态原因: ${diagnostics.statusReason}` : null,
    `运行中: ${diagnostics.running ? '是' : '否'}`,
    `MutationObserver: ${diagnostics.observerActive ? '运行中' : '未运行'}`,
    `执行次数: ${diagnostics.applyCount}`,
    `最近执行: ${diagnostics.lastRunAt ?? '无'}`,
    `正文识别: ${diagnostics.page.contentDetected ? '是' : '否'} · 登录层可见: ${
      diagnostics.page.loginWallVisible ? '是' : '否'
    }`,
    ...gateLines(diagnostics),
    `规则耗时 p50/p95: ${diagnostics.performance.p50Ms}ms / ${diagnostics.performance.p95Ms}ms`,
    '规则命中:',
  ].filter((line): line is string => line !== null);

  if (diagnostics.ruleStats.length === 0) {
    lines.push('  无');
  } else {
    for (const stat of diagnostics.ruleStats) {
      lines.push(`  ${stat.ruleId}: ${stat.matched}`);
    }
  }

  lines.push('安全降级:');
  if (diagnostics.degradations.length === 0) {
    lines.push('  无');
  } else {
    for (const item of diagnostics.degradations) {
      lines.push('  ' + item.ruleId + ' · ' + (item.kind ?? 'safety'));
    }
  }

  lines.push('错误:');
  if (diagnostics.errors.length === 0) {
    lines.push('  无');
  } else {
    lines.push(String(diagnostics.errors.length));
  }

  return lines.join('\n');
}
