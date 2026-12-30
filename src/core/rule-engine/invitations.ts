import {
  localizedInvitations,
  invitationRules,
  type InvitationRule,
} from '@/core/rule-spec/invitations';
import type { FeatureFlags, FeatureId, RuleDegradation } from '@/shared/types';
import { DomLedger } from './ledger';
import { commitSurface } from './transaction';
import { FeatureBudget, SafetyLimit } from './budget';
import { PRIVATE_ROUTE, RESTRICTED } from './prompts';

const selectors = {
  'contextual-sign-in':
    '.modal--contextual-sign-in > .modal__overlay[aria-hidden="false"] > section[role="dialog"][aria-modal="true"]',
  'app-upsell': '.guest-upsells > [role="dialog"].cta-modal',
};
const visible = (el: Element) =>
  el.getClientRects().length > 0 &&
  el.ownerDocument.defaultView?.getComputedStyle(el).visibility === 'visible';
const label = (el: Element) =>
  (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
const HIDDEN = 'data-wumen-hidden';

class Invitation {
  private ledger = new DomLedger();
  private active: Element | null = null;
  private background: Element[] = [];
  private manual = new WeakSet<Element>();
  private budget: FeatureBudget;
  constructor(private spec: InvitationRule) {
    this.budget = new FeatureBudget(spec.id, spec.budgetMs);
  }
  get entries() {
    return this.ledger.ownedAttributes;
  }
  stats() {
    return this.active ? [{ ruleId: this.spec.id, matched: 1 }] : [];
  }
  restore() {
    this.ledger.releaseAll();
    this.background = [];
    this.active = null;
  }

  private detect(doc: Document, intent: boolean) {
    const spec = this.spec;
    const matches = doc.querySelectorAll(
      spec.page === 'posts' && spec.operation === 'hide-card'
        ? 'body > .cta-modal[role=dialog]'
        : selectors[spec.surface],
    );
    if (matches.length > 1) throw new SafetyLimit('structure-drift');
    const node = matches[0];
    if (!node) return null;
    const modal = spec.operation === 'hide-portal';
    const target = modal ? node.parentElement! : node;
    if (intent || (doc.activeElement !== node && node.contains(doc.activeElement)))
      this.manual.add(node);
    if (
      this.manual.has(node) ||
      (this.active !== target && !visible(node)) ||
      (target.hasAttribute(HIDDEN) && !this.ledger.owns(target, HIDDEN, spec.id))
    )
      return null;
    const copy = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    const heading = modal ? label(node.querySelector('h2') ?? node) : copy;
    const local = modal
      ? localizedInvitations.find((entry) =>
          spec.page === 'posts'
            ? heading === entry.posts
            : heading.startsWith(entry.company[0]) &&
              heading.endsWith(entry.company[1]) &&
              heading.length > entry.company.join('').length,
        )
      : undefined;
    const expected = modal
      ? spec.page === 'posts'
        ? heading === spec.heading
        : heading.startsWith(spec.heading)
      : heading.includes(spec.heading);
    if (!local && !expected) {
      if (this.active === target) throw new SafetyLimit('structure-drift');
      return null;
    }
    if (
      node.querySelector('[role="alertdialog"],[aria-busy="true"]') ||
      // The reviewed collapsed email form reserves two empty error slots.
      // Only that exact form may contain inert placeholders. A populated
      // message or a newly mounted action immediately vetoes the transaction.
      [...node.querySelectorAll('[role="alert"]')].some(
        (alert) =>
          !alert.closest('form.contextual-sign-in-modal__sign-in-form.hidden') ||
          alert.childElementCount > 0 ||
          Boolean(label(alert)),
      ) ||
      /安全验证|安全驗證|验证码|驗證碼|本人確認|認証コード|security verification|checkpoint/i.test(
        copy,
      )
    )
      return null;
    const controls = [...node.querySelectorAll('button,a[href],[role=button]')];
    if (
      controls.length > 14 ||
      !(local?.actions ?? spec.actions).every((action) =>
        controls.some((c) => label(c) === action),
      ) ||
      node.querySelector(
        'nav,article,main,video,audio,canvas,textarea,select,[contenteditable],[role=dialog],[data-sitekey],[autocomplete="one-time-code"]',
      )
    )
      throw new SafetyLimit('structure-drift');
    if (!modal) {
      if (controls.length !== 2 || node.querySelector('form,input,iframe') || RESTRICTED.test(copy))
        return null;
      return target;
    }
    // Only the collapsed chooser is optional. Never inspect input values or frame contents.
    const form = node.querySelector('form.contextual-sign-in-modal__sign-in-form.hidden');
    if (
      !form ||
      doc.defaultView?.getComputedStyle(form).display !== 'none' ||
      node.querySelectorAll('form').length !== 1 ||
      [...node.querySelectorAll('input')].some((field) => !form.contains(field)) ||
      target.childElementCount !== 1 ||
      RESTRICTED.test(
        local && spec.page === 'company'
          ? heading.slice(local.company[0].length, -local.company[1].length)
          : heading,
      ) ||
      /captcha|challenge|security check|verify your|verification code|consent required/i.test(copy)
    )
      return null;
    for (const frame of node.querySelectorAll('iframe')) {
      if (
        frame.title !== 'Sign in with Google Button' ||
        !frame.src.startsWith('https://accounts.google.com/')
      )
        return null;
    }
    if (
      [...doc.querySelectorAll('[aria-modal=true],[role=dialog],dialog[open]')].some(
        (other) =>
          other !== node &&
          !other.matches(selectors['app-upsell'] + ',body > .cta-modal[role=dialog]') &&
          visible(other),
      )
    )
      return null;
    return target;
  }

  run(
    doc: Document,
    instance: string,
    intent: boolean,
    report: RuleDegradation[],
    onError: () => void,
  ) {
    return this.budget.run(
      () => {
        const target = this.detect(doc, intent);
        if (this.active !== target) this.restore();
        if (!target) return false;
        const content = doc.querySelector(
          this.spec.page === 'posts'
            ? 'main article'
            : 'main article,main .description__text,main [data-test-id="about-us"]',
        );
        const login = [
          ...doc.querySelectorAll<HTMLAnchorElement>('header a[href],nav a[href]'),
        ].find(
          (a) =>
            !a.closest(
              '[inert],[hidden],[aria-disabled="true"],[data-wumen-hidden],form,dialog,[role="dialog"]',
            ) &&
            !a.hasAttribute('download') &&
            !a.username &&
            !a.password &&
            a.origin === this.spec.origin &&
            ['/login', '/login/zh-cn', '/login/zh-tw', '/login/ja'].includes(a.pathname) &&
            (label(a) === 'Sign in' ||
              localizedInvitations.some((entry) => entry.login === label(a))) &&
            visible(a),
        );
        if (
          !content ||
          !visible(content) ||
          !login ||
          target.contains(login) ||
          target.contains(content) ||
          content.closest('[inert],[hidden]') ||
          login.closest('[inert],[hidden]')
        ) {
          this.restore();
          return false;
        }
        const modal = this.spec.operation === 'hide-portal';
        if (modal) {
          const landmarks = [
            content.closest('body > main'),
            login.closest('body > header'),
            doc.querySelector('body > footer'),
          ].filter((el): el is Element => !!el);
          if (
            this.active &&
            this.background.some(
              (el) => !landmarks.includes(el) || el.getAttribute('aria-hidden') !== 'false',
            )
          )
            throw new SafetyLimit('structure-drift');
          if (!this.active) {
            this.background = landmarks.filter((el) => el.getAttribute('aria-hidden') === 'true');
          }
        }
        const marker = instance + ':' + this.spec.id;
        commitSurface(
          this.ledger,
          this.spec.id,
          content,
          [
            ...this.background.map((el) => [el, 'aria-hidden', 'false'] as const),
            [target, HIDDEN, marker],
          ],
          () =>
            visible(content) &&
            visible(login) &&
            (!modal ||
              (!login.closest('[aria-hidden=true]') && !content.closest('[aria-hidden=true]'))),
          !intent && modal ? doc.activeElement : null,
        );
        this.active = target;
        return modal;
      },
      () => this.restore(),
      report,
      onError,
    );
  }
}

export class CompanyInvitations {
  private readonly rules = invitationRules.map((spec) => ({ spec, rule: new Invitation(spec) }));
  get entries() {
    return this.rules.reduce((total, { rule }) => total + rule.entries, 0);
  }
  getStats() {
    return this.rules.flatMap(({ rule }) => rule.stats());
  }
  dispose() {
    for (const { rule } of this.rules) rule.restore();
  }
  apply(
    doc: Document,
    instance: string,
    url: string,
    features: FeatureFlags,
    allows: (id: FeatureId) => boolean,
    intent: boolean,
    report: RuleDegradation[],
    onError: () => void,
  ) {
    const location = new URL(url);
    const blocked =
      PRIVATE_ROUTE.test(location.pathname) ||
      RESTRICTED.test(doc.title) ||
      doc.querySelector('[data-sitekey],input[autocomplete="one-time-code"]') ||
      // LinkedIn preloads an unrelated, unrendered frame outside the modal.
      // Any rendered verification or frame inside an actionable portal blocks both rules.
      [...doc.querySelectorAll('iframe[src*="captcha" i],iframe[title*="captcha" i]')].some(
        (frame) =>
          !frame.matches('iframe[title="reCAPTCHA"]') ||
          frame.getClientRects().length > 0 ||
          !!frame.closest('[role="dialog"],form,main,header,footer'),
      );
    let unlock = false;
    for (const { spec, rule } of this.rules) {
      if (
        blocked ||
        location.origin !== spec.origin ||
        !location.pathname.startsWith('/' + spec.page + '/') ||
        !/^\/(?:company|posts)\/[^/]+\/?$/.test(location.pathname) ||
        !features[spec.feature] ||
        !allows(spec.feature)
      )
        rule.restore();
      else if (rule.run(doc, instance, intent, report, onError)) unlock = true;
    }
    return unlock;
  }
}
