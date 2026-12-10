import { beforeEach, describe, expect, it } from 'vitest';
import { RuleEngine } from '@/core/rule-engine';
import { allFeatures, makeRule } from '../helpers';

function engine(rules: ReturnType<typeof makeRule>[], features = allFeatures()) {
  return new RuleEngine({ document, rules, features });
}

describe('RuleEngine hiding rules', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.head.innerHTML = '';
  });

  it('marks matched elements and injects a single style element', () => {
    document.body.innerHTML = '<div class="login-popup">login</div><p id="content">text</p>';
    const run = engine([makeRule({ selector: '.login-popup', action: 'removeOverlay' })]).apply();

    const popup = document.querySelector('.login-popup');
    expect(popup?.getAttribute('data-wumen-hidden')).toBe('test-rule');
    expect(document.querySelectorAll('#wumen-style')).toHaveLength(1);
    expect(run.matchedByRule).toEqual([{ ruleId: 'test-rule', matched: 1 }]);
    expect(document.getElementById('content')?.hasAttribute('data-wumen-hidden')).toBe(false);
  });

  it('unlocks scrolling for overlay rules', () => {
    document.body.innerHTML = '<div class="login-popup">login</div>';
    engine([makeRule({ selector: '.login-popup', action: 'removeOverlay' })]).apply();
    expect(document.documentElement.hasAttribute('data-wumen-scroll')).toBe(true);
  });

  it('skips rules whose feature is disabled', () => {
    document.body.innerHTML = '<div class="login-popup">login</div>';
    engine([makeRule({ selector: '.login-popup' })], allFeatures({ 'login-wall': false })).apply();
    expect(document.querySelector('.login-popup')?.hasAttribute('data-wumen-hidden')).toBe(false);
  });

  it('skips low-confidence rules', () => {
    document.body.innerHTML = '<div class="login-popup">login</div>';
    engine([makeRule({ selector: '.login-popup', confidence: 'low' })]).apply();
    expect(document.querySelector('.login-popup')?.hasAttribute('data-wumen-hidden')).toBe(false);
  });

  it('respects exceptions', () => {
    document.body.innerHTML =
      '<div class="login-popup keep-open">dialog</div><div class="login-popup">login</div>';
    engine([
      makeRule({ selector: '.login-popup', action: 'removeOverlay', exceptions: ['.keep-open'] }),
    ]).apply();
    const [kept, hidden] = Array.from(document.querySelectorAll('.login-popup'));
    expect(kept?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(hidden?.hasAttribute('data-wumen-hidden')).toBe(true);
  });

  it('filters sponsored elements by text pattern only', () => {
    document.body.innerHTML =
      '<div class="sponsored">普通内容</div><div class="sponsored">广告 · 推广</div>';
    const run = engine([
      makeRule({
        selector: '.sponsored',
        action: 'filterSponsoredContent',
        textPatterns: ['广告'],
      }),
    ]).apply();
    const [ordinary, sponsored] = Array.from(document.querySelectorAll('.sponsored'));
    expect(ordinary?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(sponsored?.getAttribute('data-wumen-hidden')).toBe('test-rule');
    expect(run.matchedByRule).toEqual([{ ruleId: 'test-rule', matched: 1 }]);
  });

  it('orders applied rules by priority', () => {
    document.body.innerHTML = '<div class="a"></div><div class="b"></div>';
    const runner = engine([
      makeRule({ id: 'low', selector: '.b', priority: 10 }),
      makeRule({ id: 'high', selector: '.a', priority: 100 }),
    ]);
    runner.apply();
    expect(runner.getRuleStats().map((stat) => stat.ruleId)).toEqual(['high', 'low']);
  });
});

describe('RuleEngine copy rules', () => {
  it('marks copyable regions and blocks copy blockers on them', () => {
    document.body.innerHTML = '<div class="article"><span id="text">hello</span></div>';
    const runner = engine([makeRule({ selector: '.article', action: 'restoreCopy' })]);
    runner.apply();

    expect(document.querySelector('.article')?.hasAttribute('data-wumen-copy')).toBe(true);

    const reached: string[] = [];
    document.addEventListener('copy', () => reached.push('document'));
    document.getElementById('text')?.dispatchEvent(new Event('copy', { bubbles: true }));
    expect(reached).toEqual([]);

    const outside = document.createElement('span');
    document.body.appendChild(outside);
    outside.dispatchEvent(new Event('copy', { bubbles: true }));
    expect(reached).toEqual(['document']);

    runner.restore();
  });
});

describe('RuleEngine restore', () => {
  it('removes attributes, styles and copy listeners', () => {
    document.body.innerHTML = '<div class="login-popup"><span id="text">hi</span></div>';
    const runner = engine([
      makeRule({ selector: '.login-popup', action: 'removeOverlay' }),
      makeRule({ id: 'copy', selector: '.login-popup', action: 'restoreCopy' }),
    ]);
    runner.apply();
    expect(document.getElementById('wumen-style')).not.toBeNull();

    runner.restore();
    expect(document.querySelector('[data-wumen-hidden]')).toBeNull();
    expect(document.querySelector('[data-wumen-copy]')).toBeNull();
    expect(document.documentElement.hasAttribute('data-wumen-scroll')).toBe(false);
    expect(document.getElementById('wumen-style')).toBeNull();

    const reached: string[] = [];
    document.addEventListener('copy', () => reached.push('document'));
    document.getElementById('text')?.dispatchEvent(new Event('copy', { bubbles: true }));
    expect(reached).toEqual(['document']);
  });

  it('does nothing after dispose', () => {
    document.body.innerHTML = '<div class="login-popup"></div>';
    const runner = engine([makeRule({ selector: '.login-popup' })]);
    runner.restore();
    expect(runner.apply()).toEqual({ applied: 0, matchedByRule: [], errors: [] });
    expect(document.querySelector('.login-popup')?.hasAttribute('data-wumen-hidden')).toBe(false);
  });

  it('reports invalid selectors instead of throwing', () => {
    document.body.innerHTML = '<div></div>';
    const runner = engine([makeRule({ selector: ':::' })]);
    const run = runner.apply();
    expect(run.errors).toHaveLength(1);
    expect(run.errors[0]).toContain('选择器无效');
  });
});
