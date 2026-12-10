import { describe, expect, it } from 'vitest';
import {
  createEmptyDiagnostics,
  formatDiagnostics,
  pushError,
  sanitizeError,
  sanitizeUrl,
} from '@/core/diagnostics';

describe('diagnostics', () => {
  it('removes query strings, hashes and credentials from URLs', () => {
    expect(sanitizeUrl('https://www.zhihu.com/question/1?token=secret#answer')).toBe(
      'https://www.zhihu.com/question/1',
    );
    expect(sanitizeUrl('https://user:pass@example.com/a/b?x=1')).toBe('https://example.com/a/b');
    expect(sanitizeUrl('not a url')).toBe('');
  });

  it('collapses whitespace and truncates long errors', () => {
    expect(sanitizeError(new Error('boom\n  here'))).toBe('boom here');
    const long = sanitizeError(new Error('x'.repeat(500)));
    expect(long).toHaveLength(240);
  });

  it('caps stored errors at 20 entries', () => {
    const errors: string[] = [];
    for (let index = 0; index < 30; index += 1) {
      pushError(errors, new Error(`error ${index}`));
    }
    expect(errors).toHaveLength(20);
    expect(errors[0]).toBe('error 0');
    expect(errors[19]).toBe('error 19');
  });

  it('creates empty diagnostics with a sanitized URL', () => {
    const diagnostics = createEmptyDiagnostics(
      'zhihu',
      '0.1.0',
      'https://www.zhihu.com/question/1?utm=tracking',
    );
    expect(diagnostics).toMatchObject({
      siteId: 'zhihu',
      adapterVersion: '0.1.0',
      running: false,
      observerActive: false,
      applyCount: 0,
      url: 'https://www.zhihu.com/question/1',
    });
  });

  it('formats sanitized diagnostics without query strings', () => {
    const diagnostics = createEmptyDiagnostics(
      'zhihu',
      '0.1.0',
      'https://www.zhihu.com/question/1?secret=1',
    );
    const text = formatDiagnostics(diagnostics);
    expect(text).toContain('Wumen 诊断信息（已脱敏）');
    expect(text).toContain('https://www.zhihu.com/question/1');
    expect(text).not.toContain('secret=1');
  });
});
