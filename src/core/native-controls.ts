import { LOCAL_BOUNDARY } from './content';
export const RESTRICTED =
  /see this post|(?:log ?in|sign in) to (?:see|view) .{0,65}(?:post|video|reel)|查看(?:这篇|此)帖子|查看(?:這篇|這則|此)貼文|登入後查看|登录后(?:可)?(?:查看|继续|加载)|请先登录|登录以继续|(?:登入|登录)以查看.{0,55}(?:貼文|帖子|影片|视频)|ログインしてこの投稿|この投稿を見る|(?:投稿|動画|リール)を見るには|captcha|challenge|verify|verification|security check|confirm your|one.time code|age.{0,10}(?:check|gate|limit)|over 18|18\+|sensitive content|adult content|members.only|subscri(?:be|ption)|premium|paywall|purchase|consent|cookie|privacy choices|验证码|驗證|验证|安全检查|人机|付费|付費|会员|會員|訂閱|订阅|年[龄齡]|認証|確認|有料|年齢|センシティブ|課金/i;
export const PRIVATE_ROUTE =
  /\/(?:accounts?|auth|login|log-in|signin|sign-in|signup|register|i\/flow|oauth|checkpoint|challenge|captcha|security|verify|settings|messages|direct|checkout|premium|subscribe)(?:\/|$)/i;
export const AUTH_ACTION =
  /^(?:log ?in|sign ?in|sign ?up|join now|create (?:a |new )?account|continue with (?:instagram|facebook|google)|(?:使用?|用|透過|通過|通过)?\s*(?:Instagram|Facebook|Google)?\s*(?:登录|登入|注册|註冊)|ログイン|新規登録|アカウントを作成|Instagramで(?:続行|ログイン)|(?:代わりに)?ユーザーネームでログイン|使用\s*Instagram\s*帳號繼續|iniciar sesión|registrarte|se connecter|s’inscrire|anmelden|registrieren)/i;

const BOUNDARY =
  'nav,form,[role="navigation"],[role="search"],[role="toolbar"],[contenteditable]:not([contenteditable="false"]),[data-sitekey]';
const CONTROLS =
  BOUNDARY +
  ',video,audio,canvas,iframe[src*="captcha" i],iframe[src*="challenge" i],input:not([type="hidden"]),select,textarea,[role="textbox"],[role="searchbox"],[role="slider"]';
const ACTIVATION =
  'button,a[href],[role="button"],[role="link"],[tabindex],[aria-haspopup],[aria-controls]';
const CLOSE = /^(?:×|✕|close|dismiss|cancel|关闭|關閉|取消|閉じる)$/i;
// Resolve lazily, once per mutation batch. A registration invite is never
// evidence that a separate sign-in route remains after the transaction.
export function nativeLogin(doc: Document) {
  let entry: Element | null | undefined;
  return (surface: Element) => {
    if (entry === undefined) {
      entry = null;
      for (const node of doc.querySelectorAll(
        'a[href*="/login" i],a[href*="/signin" i],:is(header,nav,main,[role=navigation]) :is(button,[role=button])',
      )) {
        const label = (node.getAttribute('aria-label') ?? node.textContent ?? '').trim();
        if (node.localName === 'a') {
          const dest = new URL((node as HTMLAnchorElement).href, doc.URL);
          if (
            dest.origin !== doc.location?.origin ||
            !/^\/(?:accounts\/)?(?:login|signin)(?:\/|$)/i.test(dest.pathname)
          )
            continue;
        } else if (
          !/^(?:log ?in|sign ?in|登录|登入|ログイン|iniciar sesión|se connecter|anmelden)$/i.test(
            label,
          )
        )
          continue;
        if (
          node.closest(
            'dialog,[role=dialog],[aria-modal=true],form,article,[role=article],aside,[hidden],[inert],[disabled],[aria-disabled=true],[data-wumen-hidden]',
          ) ||
          !node.getClientRects().length ||
          doc.defaultView?.getComputedStyle(node).visibility !== 'visible'
        )
          continue;
        entry = node;
        break;
      }
    }
    return (
      !!entry &&
      entry.isConnected &&
      !surface.contains(entry) &&
      !entry.closest('[data-wumen-hidden]') &&
      entry.getClientRects().length > 0
    );
  };
}
function closeOnly(control: Element) {
  const label = (control.getAttribute('aria-label') ?? control.textContent ?? '').trim();
  return control.matches('button,[role="button"]') && CLOSE.test(label) && !control.closest('form');
}

// Both the declarative engine and gate recovery must stand down *before* a
// native action. A later rollback cannot undo a site handler or form submit.
export function protectsNative(element: Element, login: boolean): boolean {
  const focus = element.ownerDocument.activeElement;
  if (
    (focus && element.contains(focus)) ||
    element.closest(BOUNDARY) ||
    element.closest(LOCAL_BOUNDARY) ||
    element.querySelector(LOCAL_BOUNDARY) ||
    element.matches(CONTROLS) ||
    element.querySelector(CONTROLS)
  )
    return true;
  if (!login) {
    const entry = 'a[href*="/login" i],a[href*="/signin" i],[aria-haspopup],[aria-controls]';
    if (element.closest('header :is(' + ACTIVATION + '),' + entry) || element.querySelector(entry))
      return true;
    const control = element.closest(ACTIVATION);
    return (
      !!control &&
      AUTH_ACTION.test((control.getAttribute('aria-label') ?? control.textContent ?? '').trim())
    );
  }
  if (element.closest('header,' + ACTIVATION) || RESTRICTED.test(element.textContent ?? ''))
    return true;
  return [...element.querySelectorAll(ACTIVATION)].some((control) => !closeOnly(control));
}
