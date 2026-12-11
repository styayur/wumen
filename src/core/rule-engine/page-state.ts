import type { PageReport, SiteDefinition } from '@/shared/types';

const STRONG_RESTRICTION = [
  /安全验证/,
  /验证码/,
  /请完成验证/,
  /访问异常|异常访问/,
  /操作过于频繁/,
  /网络环境存在风险|环境异常|网络存在风险/,
  /当前笔记暂时无法浏览/,
  /403 Forbidden/i,
  /Access Denied/i,
  /无法访问此网站/,
];

const LOGIN_GATE = [
  /登录后(查看|可查看|继续)/,
  /请先登录/,
  /请登录后/,
  /仅登录用户/,
  /登录以(查看|继续)/,
  /sign in to (view|continue)/i,
];

const RESTRICTED_PATH =
  /\/[^/?#]*(?:signin|signup|login|passport|verify|captcha|security-check)[^/?#]*(\/|$)/i;

export function isElementVisible(element: Element): boolean {
  const view = element.ownerDocument.defaultView;
  if (!view) {
    return false;
  }
  const style = view.getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
    return false;
  }
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function firstMatch(patterns: readonly RegExp[], text: string): string | null {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match) {
      return match[0];
    }
  }
  return null;
}

/**
 * Reads the page once, on demand (popup diagnostics), never on every rule run.
 * A missing content selector is not a failure: a clean page may legitimately
 * have no interference. It only turns into "restricted" together with a strong
 * access signal.
 */
export function inspectPage(doc: Document, site: SiteDefinition, currentUrl?: string): PageReport {
  const contentDetected = site.contentSelectors.some((selector) => {
    try {
      return doc.querySelector(selector) !== null;
    } catch {
      return false;
    }
  });

  const loginWallVisible = site.loginSelectors.some((selector) => {
    try {
      return Array.from(doc.querySelectorAll(selector)).some(isElementVisible);
    } catch {
      return false;
    }
  });

  const title = doc.title ?? '';
  // innerText is unavailable in some documents (and jsdom); textContent keeps
  // restriction detection working there without a visibility heuristic.
  const bodyText = (doc.body?.innerText || doc.body?.textContent || '').slice(0, 6000);
  const sample = `${title}\n${bodyText}`;
  let path = doc.location?.pathname ?? '';
  if (currentUrl) {
    try {
      path = new URL(currentUrl).pathname;
    } catch {
      // Keep the document path when the runtime URL is unavailable.
    }
  }

  const signal =
    firstMatch(STRONG_RESTRICTION, sample) ??
    (RESTRICTED_PATH.test(path) && !contentDetected ? 'restricted-path' : null) ??
    (loginWallVisible && !contentDetected ? 'login-wall' : null) ??
    (!contentDetected ? firstMatch(LOGIN_GATE, sample) : null);

  return { contentDetected, loginWallVisible, restrictionSignal: signal };
}
