import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { commitSurface } from '@/core/rule-engine/transaction';
import { DomLedger } from '@/core/rule-engine/ledger';
import { FeatureBudget } from '@/core/rule-engine/budget';
import type { RuleDegradation } from '@/shared/types';
let ledger: DomLedger;
const attr = 'data-wumen-hidden';
let content: Element, card: Element, nav: Element;
beforeEach(() => {
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
    return (this.isConnected ? [new DOMRect(0, 0, 100, 40)] : []) as unknown as DOMRectList;
  });
  document.body.innerHTML =
    '<style>[data-wumen-hidden]{display:none}</style><nav><a href="/login">login</a></nav><article>Story</article><aside>Ad</aside>';
  ledger = new DomLedger();
  content = document.querySelector('article')!;
  nav = document.querySelector('nav a')!;
  card = document.querySelector('aside')!;
});
afterEach(() => {
  vi.restoreAllMocks();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});
const commit = (verify?: () => boolean) =>
  commitSurface(
    ledger,
    'test',
    content,
    [
      [nav, 'aria-hidden', 'false'],
      [card, attr, 'w:test'],
    ],
    verify,
  );
it.each([
  'detach',
  'reparent',
  'structure',
  'verify',
  'route',
  'focus',
  'navigation',
  'throw',
  'site',
  'content',
  'style',
  'playback',
])('restores a partial %s failure and isolates the paused feature', (fault) => {
  nav.setAttribute('aria-hidden', 'true');
  const video = document.createElement('video');
  const main = document.createElement('main');
  main.append(video);
  document.body.append(main);
  const paused = vi.spyOn(video, 'paused', 'get').mockReturnValue(false);
  const write = card.setAttribute.bind(card);
  vi.spyOn(card, 'setAttribute').mockImplementationOnce((name, value) => {
    write(name, value);
    switch (fault) {
      case 'detach':
        card.remove();
        break;
      case 'reparent':
        main.append(card);
        break;
      case 'structure':
        card.append(document.createElement('form'));
        break;
      case 'route':
        history.pushState(null, '', '/login');
        break;
      case 'focus':
        (nav as HTMLElement).focus();
        break;
      case 'navigation':
        nav.remove();
        break;
      case 'content':
        content.remove();
        break;
      case 'site':
        write(name, 'site');
        break;
      case 'throw':
        throw new Error('test only');
      case 'style':
        document.querySelector('style')!.remove();
        break;
      case 'playback':
        paused.mockReturnValue(true);
    }
  });
  const report: RuleDegradation[] = [];
  const breaker = new FeatureBudget('test');
  const work = vi.fn(() => {
    commit(() => fault !== 'verify');
    return true;
  });
  const rollback = vi.fn(() => ledger.releaseRule('test'));
  for (let i = 0; i < 2; i++) expect(breaker.run(work, rollback, report, () => {})).toBe(false);
  expect(work).toHaveBeenCalledOnce();
  expect(rollback).toHaveBeenCalledOnce();
  expect(report[0]?.reason).toBe(fault === 'throw' ? 'rule-error' : 'verification-failed');
  expect(ledger.ownedAttributes).toBe(0);
  expect(nav.getAttribute('aria-hidden')).toBe('true');
  expect(card.getAttribute(attr)).toBe(fault === 'site' ? 'site' : null);
  expect(
    new FeatureBudget('next-page').run(
      () => true,
      rollback,
      report,
      () => {},
    ),
  ).toBe(true);
});
it('commits once, keeps other owners and releases twice safely', () => {
  ledger.write(content, 'data-other', 'ok', 'other');
  commit();
  commit();
  expect(ledger.releaseRule('test').restored).toBe(2);
  expect(ledger.releaseRule('test').restored).toBe(0);
  expect(content.getAttribute('data-other')).toBe('ok');
});
