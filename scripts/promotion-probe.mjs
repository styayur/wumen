// This independent observer records counts and geometry, never post text or links.
// It is serialized into an isolated test tab. Do not import extension classifiers.
export function inspectPromotions(site) {
  const visible = (e) => {
    const rect = e.getBoundingClientRect();
    const style = getComputedStyle(e);
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      style.visibility !== 'hidden' &&
      Number(style.opacity) > 0
    );
  };
  const hit = (e) => {
    const b = e.getBoundingClientRect(),
      top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return !!top && e.contains(top);
  };
  const own = document.querySelectorAll(
    '[data-wumen-static],[data-wumen-hidden$=":static-promotion"]',
  ).length;
  const entries = [...document.querySelectorAll('a[href],button,[role="button"]')].filter(
    (e) =>
      visible(e) &&
      !e.closest(
        'header,nav,footer,article,[role="article"],[role="navigation"],[role="dialog"],[aria-modal="true"],dialog,form',
      ),
  );
  const found = new Set();
  const types = { sidebar: 0, inline: 0, floating: 0, bottom: 0, app: 0 };
  let rail = null,
    account = null,
    card = false;
  for (const e of entries) {
    const title = (e.getAttribute('aria-label') || e.innerText || '').trim();
    if (site === 'threads' && e.matches('a[href*="/login"]')) {
      account = e;
      for (let n = e.parentElement, i = 0; n && i < 6; n = n.parentElement, i++) {
        if (getComputedStyle(n).position === 'sticky' && n.querySelector('footer')) {
          rail = n;
          break;
        }
      }
    }
    if (
      !/^(?:log ?in|sign ?in|sign ?up|create an account|join|continue with instagram|open (?:the )?app|get (?:the )?app|download (?:the )?app|登录|登入|注册|註冊|(?:使用?|用)\s*Instagram|打开|下载|下載|開啟|アプリ|ログイン|登録|Instagramで)/i.test(
        title,
      )
    )
      continue;
    for (
      let parent = e.parentElement, depth = 0;
      parent && depth < 6;
      parent = parent.parentElement, depth++
    ) {
      if (
        parent.matches('main,body,article,nav,footer,header,[role="main"],[role="feed"]') ||
        parent.childElementCount > 14 ||
        parent.querySelector(
          'article,textarea,video,nav,footer,input,iframe,[role="article"],[role="dialog"]',
        )
      )
        break;
      const text = parent.innerText?.trim() ?? '';
      if (text.length > 640) break;
      if (text === title || !visible(parent)) continue;
      const app =
        /better on the app|open in the app|download the app|下载.{0,14}app|下載.{0,14}app|アプリで/i.test(
          text,
        );
      const threads =
        site === 'threads' &&
        /log in or sign up (?:for|to) threads|登录或注册\s*threads|登入或註冊\s*threads|threadsにログインするかサインアップ/i.test(
          text,
        );
      if (
        !threads &&
        !app &&
        !/sign up (?:for|now|to|and)|join (?:today|the community)|never miss|don't miss|new to |登录后可|立即注册|註冊即|注册即|登録して/i.test(
          text,
        )
      )
        continue;
      if (threads) card = true;
      const style = getComputedStyle(parent);
      const fixed = ['fixed', 'sticky'].includes(style.position);
      const side = threads || parent.matches('aside,[role="complementary"]');
      if (
        !side &&
        !fixed &&
        !parent.matches(
          'section,[data-testid],[data-promoted],[data-e2e],shreddit-app-banner,shreddit-join-prompt',
        ) &&
        !parent.querySelector('h1,h2,h3,[role="heading"]')
      )
        continue;
      if (!found.has(parent)) {
        found.add(parent);
        types[
          app
            ? 'app'
            : side
              ? 'sidebar'
              : fixed
                ? style.bottom !== 'auto'
                  ? 'bottom'
                  : 'floating'
                : 'inline'
        ]++;
      }
      break;
    }
  }
  const feed =
    rail &&
    [...rail.parentElement.children].find(
      (e) => e !== rail && e.querySelector('a[href*="/post/"]'),
    );
  const box = feed?.getBoundingClientRect();
  return {
    types,
    count: found.size,
    own,
    card,
    overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
    rail: rail ? Math.round(rail.getBoundingClientRect().width) : null,
    feed: box ? Math.round(box.width) : null,
    center: box ? Math.round(Math.abs((box.left + box.right - innerWidth) / 2)) : null,
    account: !!account && hit(account),
    footer: !!rail && [...rail.querySelectorAll('footer a')].some(visible),
  };
}

export function promotionGate(row) {
  const stages = [row.before, row.after, row.restored, row.resumed, row.detail];
  if (row.blocked || stages.some((s) => s?.blocked) || row.http >= 400)
    return ['BLOCKED', row.blocked || 'access-check'];
  if (row.incomplete || !row.before?.content || !row.after?.content)
    return ['UNVERIFIED', 'incomplete-static-sample'];
  if (!row.runtime?.running || row.runtime.errors !== 0)
    return ['UNVERIFIED', 'missing-clean-runtime'];
  const a = row.before?.static,
    b = row.after?.static;
  if (!a || !b) return ['UNVERIFIED', 'static-sample-missing'];
  if (row.site === 'threads' && !a.card) return ['UNVERIFIED', 'threads-card-not-observed'];
  if (!a.count) return ['UNVERIFIED', 'no-static-control'];
  if (b.count || b.card) return ['DEGRADED', 'static-promotion-remains'];
  if (!row.runtime?.staticMatches || !b.own) return ['UNVERIFIED', 'missing-static-rule-hit'];
  if (!row.retained || row.after.content < row.before.content || row.after.media < row.before.media)
    return ['UNVERIFIED', 'public-content-changed'];
  if (b.overflow > a.overflow + 2) return ['DEGRADED', 'layout-overflow'];
  if (
    row.site === 'threads' &&
    (!b.account ||
      !b.footer ||
      !(a.rail > 0) ||
      !a.feed ||
      !a.footer ||
      b.rail !== 0 ||
      b.feed === null ||
      b.center === null ||
      b.center > 4 ||
      Math.abs(a.feed - b.feed) > 2)
  )
    return ['DEGRADED', 'threads-layout-or-login'];
  const back = row.restored?.static,
    again = row.resumed?.static;
  if (!back || !again || !row.restored.content || !row.resumed.content)
    return ['UNVERIFIED', 'rollback-not-tested'];
  if (
    back.own ||
    back.count < a.count ||
    !again.own ||
    again.count ||
    (row.site === 'threads' &&
      (!back.card ||
        back.rail !== a.rail ||
        back.feed !== a.feed ||
        back.center !== a.center ||
        again.rail !== 0 ||
        !again.account ||
        !again.footer ||
        again.card ||
        again.feed !== b.feed ||
        again.center === null ||
        again.center > 4))
  )
    return ['DEGRADED', 'static-rollback-or-resume'];
  if (
    !row.after.interactive ||
    !row.resumed.interactive ||
    !row.scrolled ||
    !row.navigated ||
    !row.detail?.interactive ||
    !row.detail.content ||
    row.detail.promo
  )
    return ['UNVERIFIED', 'static-navigation-unconfirmed'];
  if (row.detail.static?.count || row.detail.static?.card)
    return ['DEGRADED', 'promotion-after-navigation'];
  if (!row.detail.static) return ['UNVERIFIED', 'no-detail-static-evidence'];
  return ['HEALTHY', 'static-layout-login-rollback-and-navigation'];
}
