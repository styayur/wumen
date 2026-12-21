// Default-enabled public entry checks in disposable browser profiles. These never
// serve as before/after, detail navigation, or release-gate evidence.
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { buildEvidence } from './build-evidence.mjs';
import { metaLocale } from './health-status.mjs';
import { targets, protectedRoute } from './public-targets.mjs';

export function layout() {
  const locale = process.env.PROBE_LOCALE || 'en-US';
  if (!['zh-CN', 'zh-TW', 'en-US', 'ja-JP'].includes(locale)) throw Error('Unsupported locale');
  const viewport =
    process.env.PROBE_VIEWPORT === 'compact'
      ? { width: 820, height: 900 }
      : { width: 1280, height: 850 };
  return { locale, viewport };
}

export async function publicEntries(context, channel, dir, out) {
  const { locale, viewport } = layout();
  const report = {
    kind: 'entry-only',
    channel,
    locale,
    viewport,
    browser: context.browser().version(),
    ...buildEvidence(dir),
    measuredAt: new Date().toISOString(),
    results: [],
  };
  const folder = path.join(out, 'entries', channel, String(viewport.width), locale);
  mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'health.json');
  const selected = process.env.ENTRY_SITES?.split(',');
  for (const site of ['threads', 'bilibili', 'linkedin', 'rednote']) {
    if (selected ? !selected.includes(site) : site === 'rednote') continue;
    const [host, selector] = targets[site];
    const page = await context.newPage();
    const row = {
      site,
      host,
      status: 'UNVERIFIED',
      reason: 'incomplete',
      at: new Date().toISOString(),
    };
    try {
      const url = new URL('https://' + host);
      if (site === 'threads') url.searchParams.set('hl', metaLocale(locale));
      const res = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 30000 });
      row.http = res?.status();
      await page.waitForTimeout(8000);
      const dest = new URL(page.url());
      if (
        !res?.ok() ||
        dest.origin !== url.origin ||
        dest.pathname !== url.pathname ||
        protectedRoute(dest.pathname)
      ) {
        row.status = 'BLOCKED';
        row.reason = row.http >= 400 ? 'http-' + row.http : 'redirect-or-check';
        continue;
      }
      const info = await page.evaluate(
        ({ site, selector }) => {
          if (
            document.querySelector('[data-sitekey],.geetest_panel,iframe[src*="captcha" i]') ||
            /安全验证|验证码中间页|访问异常|access denied|just a moment|security check|verify you are human/i.test(
              document.title,
            )
          )
            return null;
          const visible = (el) =>
            el.getClientRects().length > 0 &&
            getComputedStyle(el).visibility === 'visible' &&
            Number(getComputedStyle(el).opacity) > 0;
          const all = (sel) => Array.from(document.querySelectorAll(sel)).filter(visible);
          const content = all(selector);
          const entries = all(
            site === 'bilibili'
              ? '.header-avatar-unlogin-wrap'
              : site === 'linkedin'
                ? 'header a[href*="/login"]'
                : 'button,a[href],[role="button"]',
          ).filter(
            (e) =>
              !e.closest('form,[role=dialog]') &&
              (!['threads', 'rednote'].includes(site) ||
                /^(log in|sign in|log in with username instead|登录|登入|改用账号登录|改以用戶名稱登入|ログイン|代わりにユーザーネームでログイン|.*用户名.*登录.*)$/i.test(
                  e.innerText?.trim() || '',
                )),
          );
          const loginLost =
            site === 'bilibili' &&
            !!document.querySelector(
              '.header-avatar-unlogin-wrap[data-wumen-hidden],[data-wumen-hidden] .header-avatar-unlogin-wrap',
            );
          return {
            lang: document.documentElement.lang.slice(0, 12).replace(/[^a-z-]/gi, ''),
            content: content.length,
            interactive: content.slice(0, 30).some((e) => {
              const b = e.getBoundingClientRect();
              const top = document.elementFromPoint(
                b.x + b.width / 2,
                b.y + Math.min(18, b.height / 2),
              );
              return !!(top && (top.contains(e) || e.contains(top)));
            }),
            entries: entries.length,
            loginLost,
            dialogs: all('[role=dialog],[aria-modal=true],.bili-mini-login').length,
            marked: document.querySelectorAll('[data-wumen-hidden]').length,
            search: site === 'bilibili' ? all('.nav-search-input').length : null,
          };
        },
        { site, selector },
      );
      if (!info) {
        row.status = 'BLOCKED';
        row.reason = 'challenge';
        continue;
      }
      row.observed = info;
      if (info.loginLost) {
        row.status = 'DEGRADED';
        row.reason = 'login-entry-lost';
        continue;
      }
      // A hit test does not activate a link or submit any form.
      if (site === 'bilibili' && info.entries === 1) {
        row.entryHit = await page
          .locator('.header-avatar-unlogin-wrap:visible')
          .getByText('登录', { exact: true })
          .click({ trial: true, timeout: 3000 })
          .then(
            () => true,
            () => false,
          );
      }
      if (!info.content) row.reason = 'no-public-content';
      else if (!info.interactive) row.reason = 'hit-test-inconclusive';
      else if (!info.entries || row.entryHit === false) row.reason = 'sign-in-unconfirmed';
      else if (info.dialogs) row.reason = 'dialog-visible';
      else if (!info.marked) row.reason = 'no-governance-observed';
      else {
        row.status = 'OBSERVED';
        row.reason = 'entry-content-and-sign-in-visible';
      }
    } catch (error) {
      row.reason = error.name === 'TimeoutError' ? 'timeout' : 'probe-error';
    } finally {
      await page.close().catch(() => {});
      report.results.push(row);
      writeFileSync(file, JSON.stringify(report, null, 2) + '\n');
    }
  }
}
