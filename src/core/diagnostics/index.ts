import type { AdapterDiagnostics } from '@/shared/types';

const MAX_ERROR_LENGTH = 240;
const MAX_ERRORS = 20;

export function sanitizeUrl(input: string): string {
  try {
    const url = new URL(input);
    return `${url.origin}${url.pathname}`;
  } catch {
    return '';
  }
}

export function sanitizeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\s+/g, ' ').slice(0, MAX_ERROR_LENGTH);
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
  };
}

export function formatDiagnostics(diagnostics: AdapterDiagnostics): string {
  const lines = [
    'Wumen 诊断信息（已脱敏）',
    `站点: ${diagnostics.siteId}`,
    `适配器版本: ${diagnostics.adapterVersion}`,
    `页面: ${diagnostics.url || 'unknown'}`,
    `运行中: ${diagnostics.running ? '是' : '否'}`,
    `MutationObserver: ${diagnostics.observerActive ? '运行中' : '未运行'}`,
    `执行次数: ${diagnostics.applyCount}`,
    `最近执行: ${diagnostics.lastRunAt ?? '无'}`,
    '规则命中:',
  ];

  if (diagnostics.ruleStats.length === 0) {
    lines.push('  无');
  } else {
    for (const stat of diagnostics.ruleStats) {
      lines.push(`  ${stat.ruleId}: ${stat.matched}`);
    }
  }

  lines.push('错误:');
  if (diagnostics.errors.length === 0) {
    lines.push('  无');
  } else {
    for (const error of diagnostics.errors) {
      lines.push(`  ${error}`);
    }
  }

  return lines.join('\n');
}
