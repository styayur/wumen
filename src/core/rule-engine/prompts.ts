import { boundedAdd } from './budget';
import { commitSurface, type Change } from './transaction';
import type { MutationBatch } from '@/core/observation';
import type { FeatureFlags, SiteDefinition } from '@/shared/types';
import type { DomLedger } from './ledger';

const MODAL =
  '[role="dialog"],[aria-modal="true"],dialog[open],desktop-dynamic-upsell-modal,[id="desktop-dynamic-upsell-dialog"],shreddit-async-loader[bundlename="desktop_auth_blocking_upsell"]';
const CARD =
  'aside,[role="complementary"],[data-testid="signupBanner"],[data-testid="AppUpsell"],[data-test-id="signup-modal"],[data-e2e="download-app"],shreddit-join-prompt,shreddit-app-banner,[data-promoted="signup"]';
const SURFACE = MODAL + ',' + CARD;
const ACTION = 'button,a[href],[role="button"],[role="link"]';
const PROTECTED =
  'main,article,nav,video,canvas,audio,[role="main"],[role="article"],[role="feed"],[contenteditable="true"],textarea,iframe,[autocomplete="one-time-code"],[autocomplete*="cc-"],[data-sitekey]';
export const RESTRICTED =
  /see this post|(?:log ?in|sign in) to (?:see|view) .{0,65}(?:post|video|reel)|查看(?:这篇|此)帖子|查看(?:這篇|這則|此)貼文|登入後查看|登录后查看|(?:登入|登录)以查看.{0,55}(?:貼文|帖子|影片|视频)|ログインしてこの投稿|この投稿を見る|(?:投稿|動画|リール)を見るには|captcha|challenge|verify|verification|security check|confirm your|one.time code|age.{0,10}(?:check|gate|limit)|over 18|18\+|sensitive content|adult content|members.only|subscri(?:be|ption)|premium|paywall|purchase|consent|cookie|privacy choices|验证码|驗證|验证|安全检查|人机|付费|付費|会员|會員|訂閱|订阅|年[龄齡]|認証|確認|有料|年齢|センシティブ|課金/i;
export const PRIVATE_ROUTE =
  /\/(?:accounts?|auth|login|log-in|signin|sign-in|signup|register|i\/flow|oauth|checkpoint|challenge|captcha|security|verify|settings|messages|direct|checkout|premium|subscribe)(?:\/|$)/i;
export const AUTH_ACTION =
  /^(?:log ?in|sign ?in|sign ?up|join now|create (?:a |new )?account|continue with (?:instagram|facebook|google)|(?:使用?|用|透過|通過|通过)?\s*(?:Instagram|Facebook|Google)?\s*(?:登录|登入|注册|註冊)|ログイン|新規登録|アカウントを作成|Instagramで(?:続行|ログイン)|(?:代わりに)?ユーザーネームでログイン|使用\s*Instagram\s*帳號繼續|iniciar sesión|registrarte|se connecter|s’inscrire|anmelden|registrieren)/i;
export const INVITE =
  /join threads|say more with threads|sign up (?:and|to|for)|see more (?:from|on)|see photos|log ?in (?:to|or)|sign in to|join (?:reddit|today|now)|create (?:a |new )?account|never miss|new to |more on |加入\s*Threads|在\s*Threads|注册就|註冊就|注册即|立即注册|註冊即|註冊以確保不錯過|立即註冊|登录以|登入以|查看更多|更多.{0,10}(?:内容|內容)|Threads[にで]|登録して|ログインして|もっと見る|regístrate para|inscrivez-vous|melde dich/i;
const APP_ACTION =
  /^(?:get (?:the )?app|open (?:the |in (?:the )?)?app|download (?:the )?app|安装|安裝|下载|下載|打开|開啟|アプリで開く|ダウンロード)/i;
export const APP_PITCH =
  /(?:better|continue|experience|view|use|read|only).{0,35}(?:the )?app|(?:下载|下載|使用|打开|開啟).{0,20}(?:app|應用|应用|客户端|客戶端)|アプリ(?:なら|で続き|を入手)/i;
export const DISMISS =
  /^(?:close|dismiss|not now|maybe later|cancel|关闭|關閉|稍后|稍後|閉じる|今はしない)$/i;
const HIDDEN = 'data-wumen-hidden';
const RULE = 'social-prompt';
const text = (node: Element) => (node.textContent ?? '').replace(/\s+/g, ' ').trim();
const label = (node: Element) => node.getAttribute('aria-label')?.trim() || text(node);

export type Interference =
  | 'login-dialog'
  | 'signup-invitation'
  | 'promotion-card'
  | 'app-download'
  | 'backdrop'
  | 'scroll-lock'
  | 'recurring-prompt';

function classify(
  node: Element,
  features: FeatureFlags,
  site: SiteDefinition,
): Interference | null {
  if (
    (site.id === 'linkedin' &&
      node.closest('.modal--contextual-sign-in,.guest-upsells,body > .cta-modal')) ||
    node.matches(PROTECTED) ||
    node.querySelector('form,input,select,[contenteditable]') ||
    node.querySelector(PROTECTED + ',' + SURFACE) ||
    node.closest(
      'article,nav,[role="article"],[role="navigation"],[hidden],[inert],[aria-hidden="true"]',
    )
  )
    return null;
  const active = node.ownerDocument.activeElement;
  if (active && node.contains(active) && active.matches('input,select,textarea,[contenteditable]'))
    return null;
  const copy = text(node);
  if (copy.length > 950 || RESTRICTED.test(copy + ' ' + (node.getAttribute('aria-label') ?? '')))
    return null;
  const controls = Array.from(node.querySelectorAll(ACTION));
  if (!controls.length || controls.length > 10) return null;
  const actions = controls.map(label);
  const modal = node.matches(MODAL);
  const dismiss =
    actions.some((s) => DISMISS.test(s)) ||
    !!node.querySelector(
      'button svg[aria-label="Close"],[role="button"] svg[aria-label="Close"],[role="button"] svg[aria-label="关闭"],[role="button"] svg[aria-label="關閉"],[role="button"] svg[aria-label="閉じる"]',
    );
  // A native dialog in the top layer makes the rest of the page inert even when hidden.
  if (node.localName === 'dialog') return null;
  if (
    features['app-prompt'] &&
    APP_PITCH.test(copy) &&
    actions.some((s) => APP_ACTION.test(s)) &&
    (dismiss || node.matches(CARD)) &&
    !node.querySelector('input,form,footer') &&
    controls.every((c) => APP_ACTION.test(label(c)) || DISMISS.test(label(c)))
  )
    return 'app-download';
  if (!features['login-wall'] || !INVITE.test(copy) || !actions.some((s) => AUTH_ACTION.test(s)))
    return null;
  if (!modal) {
    // Keep the platform's only sign-in entry and adjacent sidebar navigation.
    if (
      !dismiss ||
      node.querySelector('form,input,footer') ||
      controls.some((c) => !AUTH_ACTION.test(label(c)) && !DISMISS.test(label(c)))
    )
      return null;
    return 'promotion-card';
  }
  // Only the observed Threads welcome dialog lacks a close control.
  const welcome =
    site.id === 'threads' &&
    /threads/i.test(copy) &&
    actions.some((s) => /instagram/i.test(s)) &&
    node.matches('[aria-modal="true"]') &&
    !node.querySelector('input,form');
  if (!welcome && !dismiss) return null;
  return 'signup-invitation';
}

function viewportMask(node: Element): boolean {
  if (
    node.childElementCount ||
    text(node) ||
    !node.matches('div,span') ||
    node.hasAttribute('role') ||
    node.hasAttribute('tabindex')
  )
    return false;
  const style = node.ownerDocument.defaultView?.getComputedStyle(node);
  if (!style || !['absolute', 'fixed'].includes(style.position)) return false;
  const rect = node.getBoundingClientRect(),
    view = node.ownerDocument.defaultView!;
  return (
    rect.left <= 1 &&
    rect.top <= 1 &&
    rect.right >= view.innerWidth - 1 &&
    rect.bottom >= view.innerHeight - 1
  );
}

// Meta renders a separate fixed mask next to a deeply nested focus container.
// Ascend only through a dedicated portal. Never hide an application root.
function portalFor(node: Element, content: Element): Element {
  let target = node;
  for (
    let parent = node.parentElement, depth = 0;
    parent && depth < 10;
    parent = parent.parentElement, depth++
  ) {
    if (
      parent === node.ownerDocument.body ||
      parent.contains(content) ||
      parent.matches(PROTECTED) ||
      parent.querySelector(PROTECTED)
    )
      break;
    if (
      [...parent.querySelectorAll(SURFACE + ',' + ACTION + ',input,[tabindex="0"]')].some(
        (el) => !node.contains(el),
      )
    )
      break;
    if ([...parent.children].some(viewportMask)) target = parent;
    if (
      parent.childElementCount === 1 &&
      parent.firstElementChild === node &&
      parent.getAttribute('aria-hidden') === 'false' &&
      node.ownerDocument.defaultView?.getComputedStyle(parent).position === 'fixed'
    )
      target = parent;
    // A second, inert curtain can be mounted alongside the dialog portal.
    // Only accept an empty branch with its own viewport mask in the same pair.
    if (
      target !== node &&
      parent.childElementCount === 2 &&
      [...parent.children].some(
        (sibling) =>
          !sibling.contains(node) &&
          sibling.getAttribute('aria-hidden') === 'true' &&
          !text(sibling) &&
          !sibling.querySelector('img,svg,[role],button,a,input,iframe') &&
          [...(sibling.firstElementChild?.children ?? [])].some(viewportMask),
      )
    )
      target = parent;
  }
  return target;
}

export class SocialPrompts {
  private readonly surfaces = new Set<Element>();
  private readonly manual = new WeakSet<Element>();
  private readonly owned = new Map<Element, Element>();
  private readonly seen = new WeakSet<Element>();
  private readonly stats = new Map<Interference, number>();
  private background: Element | null = null;
  private content: Element | null = null;
  private readonly observedKinds = new Set<Interference>();
  constructor(
    private doc: Document,
    private site: SiteDefinition,
    private ledger: DomLedger,
    private instance: string,
    private features: FeatureFlags,
  ) {}
  getStats() {
    return [...this.stats].map(([type, matched]) => ({
      ruleId: this.site.id + '-' + type,
      matched,
    }));
  }

  dispose() {
    this.ledger.releaseRule(RULE);
    this.surfaces.clear();
    this.owned.clear();
    this.stats.clear();
    this.content = this.background = null;
  }

  private discover(batch?: MutationBatch) {
    if (batch?.removed.length)
      for (const el of this.surfaces) if (!el.isConnected) this.surfaces.delete(el);
    if (!batch) {
      this.surfaces.clear();
      this.doc.querySelectorAll(SURFACE).forEach((el) => boundedAdd(this.surfaces, el));
    } else {
      for (const node of batch.added) {
        if (node.matches(SURFACE)) boundedAdd(this.surfaces, node);
        if (node.childElementCount)
          node.querySelectorAll(SURFACE).forEach((el) => boundedAdd(this.surfaces, el));
      }
      for (const el of batch.attributes.keys())
        if (el.matches(SURFACE)) boundedAdd(this.surfaces, el);
    }
    for (const el of this.surfaces)
      if (!el.isConnected || !el.matches(SURFACE)) this.surfaces.delete(el);
  }

  apply(
    batch: MutationBatch | undefined,
    intent: boolean,
    url: string,
    interacted = false,
  ): boolean {
    if (
      batch &&
      !this.surfaces.size &&
      !this.owned.size &&
      !batch.added.length &&
      !batch.attributes.size
    )
      return false;
    this.discover(batch);
    this.stats.clear();
    const count = (type: Interference) => this.stats.set(type, (this.stats.get(type) ?? 0) + 1);
    const selector = this.site.contentSelectors.join(',');
    if (
      !this.content?.isConnected ||
      !this.content.matches(selector) ||
      this.content.closest(SURFACE + ', [hidden], [inert]') ||
      !this.content.getClientRects().length
    ) {
      this.content = null;
      if (this.surfaces.size)
        this.content =
          Array.from(this.doc.querySelectorAll(selector)).find(
            (el) => !el.closest(SURFACE + ',[hidden],[inert]') && el.getClientRects().length > 0,
          ) ?? null;
    }
    const content = this.content;
    const desired = new Map<Element, Element>();
    let otherModal = false,
      modal = false;
    const safe =
      this.surfaces.size &&
      content &&
      !PRIVATE_ROUTE.test(new URL(url).pathname) &&
      !RESTRICTED.test(this.doc.title) &&
      !this.doc.querySelector(
        'iframe[src*="captcha"],[data-sitekey],input[autocomplete="one-time-code"]',
      );
    for (const surface of this.surfaces) {
      if (interacted && surface.contains(this.doc.activeElement)) this.manual.add(surface);
      // A site may reuse its welcome container for a form after a deliberate sign-in.
      // Leave an unchanged, already hidden welcome behind the new dialog.
      if (intent && (!this.owned.has(surface) || surface.querySelector('input,form')))
        this.manual.add(surface);
      const kind =
        safe && !this.manual.has(surface) && !surface.contains(content)
          ? classify(surface, this.features, this.site)
          : null;
      if (!kind || !content) {
        if (surface.matches(MODAL) && (this.owned.has(surface) || surface.getClientRects().length))
          otherModal = true;
        continue;
      }
      const isModal = surface.matches(MODAL);
      const previous = this.owned.get(surface);
      // Recheck portal isolation when the application reuses a container.
      const target =
        previous &&
        previous !== surface &&
        previous.contains(surface) &&
        !previous.contains(content) &&
        !previous.querySelector(PROTECTED) &&
        ![...previous.querySelectorAll(SURFACE + ',' + ACTION + ',input')].some(
          (el) => !surface.contains(el),
        )
          ? previous
          : isModal
            ? portalFor(surface, content)
            : surface;
      if (target.hasAttribute(HIDDEN) && !this.ledger.owns(target, HIDDEN, RULE)) continue;
      if (!previous && !surface.getClientRects().length) continue;
      desired.set(surface, target);
      count(kind);
      if (!this.seen.has(surface)) {
        if (this.observedKinds.has(kind)) count('recurring-prompt');
        this.seen.add(surface);
        this.observedKinds.add(kind);
      }
      if (target !== surface) count('backdrop');
      modal ||= isModal;
    }
    for (const [surface, target] of this.owned) {
      if (desired.get(surface) === target) continue;
      this.ledger.release(target, HIDDEN, RULE);
      this.owned.delete(surface);
    }
    const changes: Change[] = [...desired.values()].map((target) => [
      target,
      HIDDEN,
      this.instance + ':' + RULE,
    ]);
    const unlock = modal && !otherModal;
    const previous = this.background;
    let background =
      unlock && content && ['threads', 'facebook', 'instagram'].includes(this.site.id)
        ? previous?.contains(content)
          ? previous
          : content.closest('[aria-hidden="true"]')
        : null;
    while (
      background &&
      background !== previous &&
      this.doc.defaultView?.getComputedStyle(background).position !== 'fixed'
    )
      background = background.parentElement?.closest('[aria-hidden="true"]') ?? null;
    if (
      previous &&
      (previous !== background ||
        this.doc.defaultView?.getComputedStyle(previous).position !== 'fixed')
    )
      this.ledger.release(previous, 'aria-hidden', RULE);
    this.background = null;
    if (
      background &&
      background.parentElement &&
      !background.closest(SURFACE) &&
      this.doc.defaultView?.getComputedStyle(background).position === 'fixed'
    ) {
      changes.push([background, 'aria-hidden', 'false']);
      this.background = background;
    }
    const autoFocus =
      !interacted &&
      !intent &&
      [...desired.keys()].some((el) => el.matches(MODAL) && el.contains(this.doc.activeElement))
        ? this.doc.activeElement
        : null;
    if (content) commitSurface(this.ledger, RULE, content, changes, undefined, autoFocus);
    for (const [surface, target] of desired) this.owned.set(surface, target);
    if (unlock) count('scroll-lock');
    return unlock;
  }
}
