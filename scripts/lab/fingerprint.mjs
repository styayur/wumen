// Offline developer tool. Serialized into a Playwright fixture. It cannot
// select a host, click, mutate, fetch, or grant rule authorization.
export function fingerprint(node) {
  const doc = node.ownerDocument;
  const win = doc.defaultView;
  const main = doc.querySelector('main,article,[role=main]');
  const box = node.getBoundingClientRect();
  const view = { left: 0, top: 0, right: win.innerWidth, bottom: win.innerHeight };
  const area = (r) => Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);
  const intersect = (a, b) => ({
    left: Math.max(a.left, b.left),
    right: Math.min(a.right, b.right),
    top: Math.max(a.top, b.top),
    bottom: Math.min(a.bottom, b.bottom),
  });
  const ratio = (v, n) => (n ? Math.round((100 * v) / n) : 0);
  const clip = intersect(box, view);
  const body = main && intersect(view, main.getBoundingClientRect());
  const style = win.getComputedStyle(node);
  let contexts = 0;
  for (
    let ancestor = node, depth = 0;
    ancestor && depth++ < 12;
    ancestor = ancestor.parentElement
  ) {
    const css = ancestor === node ? style : win.getComputedStyle(ancestor);
    if (
      ['fixed', 'sticky'].includes(css.position) ||
      Number(css.opacity) < 1 ||
      (css.transform && css.transform !== 'none') ||
      css.isolation === 'isolate' ||
      (css.position !== 'static' && css.zIndex && css.zIndex !== 'auto')
    )
      contexts++;
  }
  const fixed = ['fixed', 'absolute'].includes(style.position);
  const independent =
    'nav,[role=navigation],[role=search],form,article,video,audio,textarea,iframe,[contenteditable],[role=toolbar],input,select,canvas,[data-sitekey]';
  const occupied = area(clip);
  const overlap = body ? intersect(clip, body) : null;
  const top =
    overlap && area(overlap) && doc.elementsFromPoint
      ? doc.elementsFromPoint(
          (overlap.left + overlap.right) / 2,
          (overlap.top + overlap.bottom) / 2,
        )[0]
      : null;
  const topology = {
    viewport: win.innerWidth < 1000 ? 'compact' : 'desktop',
    fraction: ratio(occupied, area(view)),
    coverage: body ? ratio(area(overlap), area(body)) : 0,
    independent: !!(node.closest(independent) || node.querySelector(independent)),
    insideMain: !!main?.contains(node),
    containsMain: !!main && node.contains(main),
    occludes: top ? node.contains(top) : null,
    consumesSpace: !fixed && occupied > 0,
    contexts,
    position: fixed ? 'overlay' : style.position === 'sticky' ? 'sticky' : 'flow',
    edge:
      clip.bottom >= view.bottom - 8
        ? 'bottom'
        : clip.top <= 8
          ? 'top'
          : clip.left >= view.right / 2
            ? 'right'
            : 'interior',
  };
  const label = (el) =>
    (el.getAttribute('aria-label') || el.textContent || '').slice(0, 120).trim();
  const actions = [...node.querySelectorAll('button,a[href],[role=button],[role=link]')];
  const kinds = actions
    .slice(0, 12)
    .map((el) => {
      const s = label(el);
      if (/^(dismiss|close|not now|关闭|關閉|閉じる)$/i.test(s)) return 'dismiss';
      if (/^(sign up|join now|log in|注册|註冊|登录|登入|新規登録|ログイン)$/i.test(s))
        return 'auth';
      if (/^(get the app|open the app|下载应用|下載應用|アプリで開く)$/i.test(s)) return 'app';
      return 'unknown';
    })
    .sort();
  const text = (node.textContent ?? '').slice(0, 701);
  const restricted =
    /captcha|verify|verification|payment|paywall|subscri|members.only|18\+|age check|验证码|驗證|付费|年齢|有料/i.test(
      text,
    );
  const intent =
    /sign up to|join the conversation|注册以|註冊以|登录或注册|登入或註冊|新規登録して/i.test(text)
      ? 'invite'
      : /better on the app|使用.{0,12}应用|使用.{0,12}應用|アプリで続き/i.test(text)
        ? 'app'
        : 'unknown';
  const role = node.matches('[role=dialog],dialog')
    ? 'dialog'
    : node.matches('aside,[role=complementary]')
      ? 'aside'
      : 'other';
  const shape = Array.from(node.querySelectorAll('*'))
    .slice(0, 32)
    .map((el) =>
      el.matches('button,a,[role=button]')
        ? 'action'
        : el.matches(independent)
          ? 'native'
          : el.matches('h1,h2,h3,[role=heading]')
            ? 'heading'
            : 'node',
    );
  let hash = 0;
  for (const c of [role, ...shape].join('|')) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) >>> 0;
  return {
    version: 1,
    role,
    intent,
    kinds,
    shape: hash.toString(16),
    topology,
    dismiss: kinds.includes('dismiss'),
    challenge: !!doc.querySelector('[data-sitekey]'),
    restricted,
    bounded: actions.length <= 12 && text.length <= 700 && node.childElementCount <= 12,
    content: !!body && area(body) > 0 && occupied > 0,
  };
}

export function discover(f, reference) {
  if (f.version !== 1 || (reference && reference.version !== 1))
    throw new Error('Unknown fingerprint version');
  const reasons = [];
  if (
    f.challenge ||
    f.topology.independent ||
    f.topology.containsMain ||
    f.restricted ||
    !f.bounded ||
    !f.content
  )
    return { status: 'protected', reasons: ['protected-or-uncertain'] };
  const pitch = f.intent !== 'unknown';
  const action = f.kinds.includes(f.intent === 'invite' ? 'auth' : 'app');
  if (pitch) reasons.push('invitation');
  if (action) reasons.push('related-control');
  if (f.dismiss) reasons.push('dismiss');
  if (f.topology.occludes) reasons.push('over-content');
  if (f.kinds.includes('unknown')) return { status: 'protected', reasons: ['unrelated-control'] };
  const stable =
    reference &&
    ['role', 'shape', 'intent', 'dismiss'].every((k) => f[k] === reference[k]) &&
    f.kinds.join() === reference.kinds.join();
  const drift = reference
    ? ['role', 'intent', 'shape', 'kinds', 'dismiss'].filter(
        (k) => String(f[k]) !== String(reference[k]),
      )
    : [];
  if (pitch && action && f.dismiss && f.role !== 'other' && (!reference || stable))
    return { status: 'exact-candidate', reasons, drift };
  const similar =
    reference && f.intent === reference.intent && f.kinds.join() === reference.kinds.join();
  return {
    status: similar && pitch && action && f.dismiss ? 'fuzzy-candidate' : 'unknown',
    reasons,
    drift,
  };
}
