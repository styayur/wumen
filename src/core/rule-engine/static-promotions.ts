import { boundedAdd, SafetyLimit } from './budget';
import { rail as railRule } from '../rule-spec/rail';
import titles from '../rule-spec/threads-titles.json';
import { commitSurface, type Change } from './transaction';
import type { MutationBatch } from '@/core/observation';
import type { FeatureFlags, FeatureId, SiteDefinition } from '@/shared/types';
import type { DomLedger } from './ledger';
import { AUTH_ACTION, INVITE, APP_PITCH, DISMISS, PRIVATE_ROUTE, RESTRICTED } from './prompts';

// Positive evidence for cards lives outside the modal classifier. No close
// button, backdrop or scroll lock is needed. Ordinary navigation is excluded.
const SLOT = [
  'aside',
  '[role="complementary"]',
  '[data-promoted="signup"]',
  '[data-promoted="app"]',
  '[data-testid="signupBanner"]',
  '[data-testid="AppUpsell"]',
  '[data-testid="BottomBar"]',
  '[data-test-id="signup-modal"]',
  '[data-e2e="download-app"]',
  'shreddit-join-prompt',
  'yt-mealbar-promo-renderer',
  'ytd-banner-promo-renderer',
  '[data-test-id="signup-banner"]',
  '[data-testid="signup-prompt"]',
  'shreddit-app-banner',
  '[data-testid="loggedOutBar"]',
  '[data-testid="signup-card"]',
  '[data-testid="login-banner"]',
  '[data-testid="app-banner"]',
].join(',');
const CONTROL = 'a[href],button,[role="button"],[role="link"]';
const SEED =
  SLOT +
  ',button,[role="button"],a[href*="login" i],a[href*="sign" i],a[href*="join" i],a[href*="register" i],a[href*="app" i],a[href*="download" i]';
const BOUNDARY =
  'header,nav,article,dialog,form,[role="dialog"],[aria-modal="true"],[role="article"],[role="navigation"],[role="menu"],[role="menubar"],[role="toolbar"],[contenteditable="true"],[inert],[hidden]';
const STOP = 'body,html,main,[role="main"],[role="feed"],' + BOUNDARY;
const PROTECT =
  STOP +
  ',footer,video,audio,canvas,iframe,input,select,textarea,[data-sitekey],time,[role="search"],[role="textbox"],[role="listitem"],[aria-live]';
const APP =
  /^(?:get (?:the )?app|open (?:the |in (?:the )?)?app|download (?:the )?app|(?:安装|安裝|下载|下載|打开|開啟).{0,16}(?:app|客户端|應用|应用|客戶端)|アプリで開く|アプリをダウンロード)/i;
const OFFER =
  /sign up (?:today|now)|don['’]t miss (?:out|what)|new to (?:x|reddit|facebook)|join (?:the conversation|the community)|log in or sign up|登录或注册|登入或註冊|注册以|註冊以|立即登入|登录后可|登入後可|注册即可|ログインするかサインアップ|新規登録して/i;
const threadTitle = (el: Element) => titles.includes(clean(el.textContent).toLowerCase());
const HIDDEN = 'data-wumen-hidden';
const PART = 'data-wumen-static';
const RULE = 'static-promotion';
type Kind = 'sidebar' | 'inline' | 'floating' | 'bottom' | 'app';
type Match = { kind: Kind; parts: Map<Element, string> };
const clean = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();
function textWithout(el: Element, exclude: string): string {
  const walker = el.ownerDocument.createTreeWalker(el, 4);
  const pieces: string[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement;
    if (parent && !parent.closest(exclude)) pieces.push(n.nodeValue ?? '');
  }
  return clean(pieces.join(' '));
}
function label(el: Element): string {
  const aria = el.getAttribute('aria-label');
  if (aria) return clean(aria);
  return el.querySelector('svg title') ? textWithout(el, 'svg') : clean(el.textContent);
}
const visible = (el: Element) => el.getClientRects().length > 0;

export function staticCss(id: string): string {
  const part = (role: string) => '[' + PART + '="' + id + ':' + role + '"]';
  return [
    part('card') + '{display:contents!important}',
    part('rail') +
      '{flex:0 0 0!important;inline-size:0!important;min-inline-size:0!important;margin:0!important;padding:0!important;overflow:visible!important}',
    part('login') +
      '{position:fixed!important;inset-block-start:20px!important;inset-inline-end:24px!important;max-inline-size:calc(50vw - 360px)!important;text-align:end!important;margin:0!important;white-space:normal!important;z-index:1}',
    part('login') +
      ' a{white-space:normal!important;overflow-wrap:anywhere!important;color:inherit!important}',
    part('legal') +
      '{position:fixed!important;inset-block-end:12px!important;inset-inline-end:20px!important;inline-size:min(300px,calc(50vw - 360px))!important;box-sizing:border-box!important;overflow-wrap:anywhere!important}',
  ].join('\n');
}

// In the desktop Threads layout the account link and footer share a flex
// column with the pitch. Keep the original nodes, URLs and event handlers.
function threadsParts(
  card: Element,
  controls: Element[],
  content: Element,
): Map<Element, string> | null {
  const link = controls.find((c) =>
    c.matches('a[href="/login"],a[href^="/login?"],a[href="https://www.threads.com/login"]'),
  );
  const cta = controls.find((c) => /instagram/i.test(label(c)) && AUTH_ACTION.test(label(c)));
  const rail = card.parentElement,
    row = rail?.parentElement;
  const win = card.ownerDocument.defaultView;
  if (
    !link ||
    !cta ||
    !win ||
    !rail ||
    !row ||
    !row.contains(content) ||
    rail.contains(content) ||
    controls.length !== railRule.controlCount ||
    ![...card.children].some(threadTitle) ||
    ![...card.children].every(
      (child) =>
        child.contains(link) || child.contains(cta) || !child.querySelector('img,svg,' + CONTROL),
    ) ||
    !['flex', 'inline-flex'].includes(win.getComputedStyle(row).display) ||
    win.innerWidth < railRule.minWidth ||
    win.getComputedStyle(rail).position !== 'sticky'
  )
    return null;
  const slot = [...card.children].find((el) => el.contains(link));
  if (!slot || slot.contains(cta) || clean(slot.textContent) !== clean(link.textContent))
    return null;
  const parts = new Map<Element, string>([
    [card, 'card'],
    [rail, 'rail'],
    [slot, 'login'],
  ]);
  for (const el of rail.children) {
    if (el === card) continue;
    if (el.matches('footer')) parts.set(el, 'legal');
    else if (
      clean(el.textContent) ||
      el.querySelector(CONTROL + ',input,svg,img') ||
      el.matches(CONTROL)
    )
      return null;
    else parts.set(el, 'hide');
  }
  for (const el of card.children) if (el !== slot) parts.set(el, 'hide');
  // Only collapse an empty layout spacer, never the navigation itself.
  const first = row.firstElementChild;
  if (
    row.children.length === 3 &&
    first?.matches('div:empty:not([role]):not([tabindex])') &&
    first !== rail &&
    row.children[1]?.contains(content) &&
    first.getBoundingClientRect().width <= 100
  )
    parts.set(first, 'hide');
  return parts;
}

export class StaticPromotions {
  // Retain only prospective or active promotions. Background asides,
  // unrelated controls and discarded virtual rows must not accumulate.
  private readonly slots = new Set<Element>();
  private readonly current = new Map<Element, Match>();
  private readonly manual = new WeakSet<Element>();
  private content: Element | null = null;
  private readonly selector: string;
  constructor(
    private doc: Document,
    private site: SiteDefinition,
    private ledger: DomLedger,
    private instance: string,
    private features: FeatureFlags,
    private allows: (feature: FeatureId) => boolean,
    private protects: (el: Element) => boolean,
  ) {
    this.selector = site.contentSelectors.join(',');
  }
  // SPA frameworks can clone decorated markup. Clones have no ledger entry.
  // Remove only values issued by this instance before reclassifying them.
  private clearClones(root: Element) {
    const selector =
      '[' +
      PART +
      '^="' +
      this.instance +
      ':"],[' +
      HIDDEN +
      '="' +
      this.instance +
      ':' +
      RULE +
      '"]';
    const clear = (el: Element) => {
      const part = el.getAttribute(PART);
      if (
        part?.startsWith(this.instance + ':') &&
        ['login', 'legal', 'rail', 'card'].includes(part.slice(this.instance.length + 1)) &&
        !this.ledger.owns(el, PART, RULE)
      )
        el.removeAttribute(PART);
      if (
        el.getAttribute(HIDDEN) === this.instance + ':' + RULE &&
        !this.ledger.owns(el, HIDDEN, RULE)
      )
        el.removeAttribute(HIDDEN);
    };
    if (root.matches(selector)) clear(root);
    if (root.childElementCount) root.querySelectorAll(selector).forEach(clear);
  }
  dispose() {
    if (this.current.size && this.doc.documentElement) this.clearClones(this.doc.documentElement);
    this.ledger.releaseRule(RULE);
    this.slots.clear();
    this.current.clear();
    this.content = null;
  }
  getStats() {
    const byKind = new Map<Kind, number>();
    for (const { kind } of this.current.values()) byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
    return [...byKind].map(([kind, matched]) => ({
      ruleId: this.site.id + '-static-' + kind,
      matched,
    }));
  }

  private seed(el: Element) {
    if (
      el.matches(SLOT) &&
      el.childElementCount <= 12 &&
      !el.closest(BOUNDARY) &&
      el.querySelector(CONTROL)
    ) {
      const copy = el.textContent ?? '';
      if (copy.length < 700 && (OFFER.test(copy) || APP_PITCH.test(copy) || INVITE.test(copy)))
        boundedAdd(this.slots, el);
    }
    if (!el.matches(CONTROL) || el.closest(BOUNDARY)) return;
    const action = label(el);
    if (!AUTH_ACTION.test(action) && !APP.test(action) && !OFFER.test(action)) return;
    for (
      let node = el.parentElement, depth = 0;
      node && depth < 6;
      node = node.parentElement, depth++
    ) {
      if (node.matches(STOP) || node.childElementCount > 12) break;
      // Stop before reading feed text from a large ancestor.
      if (node.querySelector(PROTECT) || node.querySelector(this.selector)) break;
      const text = clean(node.textContent);
      if (text.length > 580) break;
      if (text !== action && (INVITE.test(text) || OFFER.test(text) || APP_PITCH.test(text))) {
        boundedAdd(this.slots, node);
        if (node.matches(SLOT) || node.querySelectorAll(CONTROL).length >= 2) break;
      }
    }
  }
  private discover(batch?: MutationBatch) {
    if (!batch) this.slots.clear();
    else if (batch.removed.length)
      for (const el of this.slots) if (!el.isConnected) this.slots.delete(el);
    let examined = 0;
    const visit = (node: Element) => {
      if (++examined > 2048) throw new SafetyLimit('candidate-limit');
      this.seed(node);
    };
    for (const root of batch?.added ?? [this.doc.documentElement]) {
      if (this.current.size) this.clearClones(root);
      if (root.matches(SEED)) visit(root);
      if (root.childElementCount) root.querySelectorAll(SEED).forEach(visit);
    }
    if (batch) {
      for (const node of batch.attributes.keys()) if (node.matches(SEED)) visit(node);
      for (const el of new Set([...batch.text, ...batch.parents])) {
        const action = el.closest(CONTROL);
        if (action) visit(action);
        else if (!el.matches(STOP) && el.childElementCount <= 8) {
          if (el.matches(SLOT)) visit(el);
          // A delayed pitch can arrive as a text node next to existing buttons.
          if (el.matches('h1,h2,h3,h4,p,span,div,section')) {
            const host = el.matches('h1,h2,h3,h4,p,span') ? el.parentElement : el;
            if (
              host &&
              !host.matches(STOP) &&
              host.childElementCount <= 8 &&
              [...host.childNodes].some(
                (n) =>
                  n.nodeType === 3 ||
                  n.nodeName === 'H2' ||
                  n.nodeName === 'SPAN' ||
                  n.nodeName === 'P',
              )
            ) {
              const control = host.querySelector(CONTROL);
              if (control) visit(control);
            }
          }
        }
      }
    }
    for (const el of this.slots) if (!el.isConnected) this.slots.delete(el);
  }

  private classify(el: Element, content: Element, previous?: Match): Match | null {
    if (
      el === content ||
      el.contains(content) ||
      el.closest(BOUNDARY + ',footer') ||
      el.querySelector(PROTECT) ||
      el.querySelector(this.selector) ||
      this.protects(el) ||
      el.childElementCount > 12 ||
      this.manual.has(el) ||
      (!previous && !visible(el)) ||
      el.closest('[aria-hidden="true"]') ||
      (this.doc.activeElement &&
        el.contains(this.doc.activeElement) &&
        !this.doc.activeElement.closest('[data-wumen-static$=":login"]'))
    )
      return null;
    const copy = clean(el.textContent);
    if (!copy || copy.length > 580 || RESTRICTED.test(copy + ' ' + label(el))) return null;
    const controls = [...el.querySelectorAll(CONTROL)];
    if (!controls.length || controls.length > 6) return null;
    const auth = this.features['login-wall'] && this.allows('login-wall');
    if (this.site.id === 'threads') {
      if (auth && [...el.children].some(threadTitle)) {
        const parts = threadsParts(el, controls, content);
        if (parts) return { kind: 'sidebar', parts };
      }
      // An unrecognized title, changed layout or missing title revision must
      // never let the generic offer rule hide the account chooser wholesale.
      if (
        controls.some((control) => control.matches('a[href],[role="link"]')) ||
        controls.filter((control) => AUTH_ACTION.test(label(control))).length > 1
      )
        return null;
    }
    const actions = controls.map(label);
    const app =
      this.features['app-prompt'] &&
      this.allows('app-prompt') &&
      APP_PITCH.test(copy) &&
      actions.some((a) => APP.test(a)) &&
      actions.every((a) => APP.test(a) || DISMISS.test(a));
    const signup =
      auth &&
      (INVITE.test(copy) || OFFER.test(copy)) &&
      actions.some((a) => AUTH_ACTION.test(a)) &&
      actions.every((a) => AUTH_ACTION.test(a) || DISMISS.test(a));
    if (!app && !signup) return null;
    if (el.querySelector('figure,picture') || (!el.matches(SLOT) && el.querySelector('img')))
      return null;
    // Copy must be independent of the CTA. A plain login or download link is navigation.
    const body = textWithout(el, CONTROL + ',svg');
    if (!body || !(app ? APP_PITCH.test(body) : INVITE.test(body) || OFFER.test(body))) return null;
    const style = this.doc.defaultView?.getComputedStyle(el);
    const fixed = style?.position === 'fixed' || style?.position === 'sticky';
    if (
      !el.matches(SLOT) &&
      !fixed &&
      !el.matches('section,[role="region"]') &&
      !el.querySelector('h1,h2,h3,h4,[role="heading"]') &&
      controls.length < 2
    )
      return null;
    const kind = app
      ? 'app'
      : fixed
        ? style?.bottom && style.bottom !== 'auto'
          ? 'bottom'
          : 'floating'
        : el.matches('aside,[role="complementary"]')
          ? 'sidebar'
          : 'inline';
    return { kind, parts: new Map([[el, 'hide']]) };
  }

  apply(
    batch: MutationBatch | undefined,
    intent: boolean,
    url: string,
    login: (surface: Element) => boolean = () => false,
  ) {
    this.discover(batch);
    if (!this.slots.size && !this.current.size) {
      this.content = null;
      return;
    }
    if (
      !this.content?.isConnected ||
      !this.content.matches(this.selector) ||
      !visible(this.content) ||
      this.content.closest('dialog,[role="dialog"],[hidden],[inert]')
    ) {
      this.content =
        Array.from(this.doc.querySelectorAll(this.selector)).find(
          (el) => visible(el) && !el.closest('dialog,[role="dialog"],[hidden],[inert]'),
        ) ?? null;
    }
    const content = this.content;
    const safe =
      content &&
      !PRIVATE_ROUTE.test(new URL(url).pathname) &&
      !RESTRICTED.test(this.doc.title) &&
      !this.doc.querySelector(
        'iframe[src*="captcha"],[data-sitekey],input[autocomplete="one-time-code"]',
      );
    const ancestors = new Set<Element>();
    const wanted = new Map<Element, Match>();
    for (const el of this.slots) {
      if (intent && !this.current.has(el)) this.manual.add(el);
      const match = safe && content ? this.classify(el, content, this.current.get(el)) : null;
      if (
        match &&
        match.kind !== 'app' &&
        ![...match.parts.values()].includes('login') &&
        !login(el)
      )
        continue;
      if (!match) {
        const text = el.textContent ?? '';
        if (
          !el.querySelector(CONTROL) ||
          el.childElementCount > 12 ||
          el.closest(BOUNDARY) ||
          text.length > 700 ||
          !(OFFER.test(text) || INVITE.test(text) || APP_PITCH.test(text))
        )
          this.slots.delete(el);
        continue;
      }
      if (ancestors.has(el)) continue;
      for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        ancestors.add(parent);
        wanted.delete(parent);
      }
      const conflict = [...match.parts].some(([node, part]) => {
        const attr = part === 'hide' ? HIDDEN : PART;
        return (
          node.hasAttribute(attr) &&
          (!this.ledger.owns(node, attr, RULE) ||
            node.getAttribute(attr) !== this.instance + ':' + (part === 'hide' ? RULE : part))
        );
      });
      if (!conflict) wanted.set(el, match);
    }
    for (const [el, match] of this.current) {
      for (const [node, part] of match.parts)
        if (wanted.get(el)?.parts.get(node) !== part)
          this.ledger.release(node, part === 'hide' ? HIDDEN : PART, RULE);
    }
    this.current.clear();
    const changes: Change[] = [];
    for (const match of wanted.values()) {
      for (const [node, part] of match.parts)
        changes.push([
          node,
          part === 'hide' ? HIDDEN : PART,
          this.instance + ':' + (part === 'hide' ? RULE : part),
        ]);
    }
    if (content)
      commitSurface(this.ledger, RULE, content, changes, () =>
        [...wanted].every(
          ([el, m]) => m.kind === 'app' || [...m.parts.values()].includes('login') || login(el),
        ),
      );
    for (const [el, match] of wanted) this.current.set(el, match);
  }
}
