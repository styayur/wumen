import { beforeEach, describe, expect, it } from 'vitest';
import { RuleEngine } from '@/core/rule-engine';
import { requireSiteById } from '@/shared/sites';
import type { SiteDefinition } from '@/shared/types';
import { allFeatures, makeRule } from '../helpers';

function engine(
  rules: ReturnType<typeof makeRule>[],
  features = allFeatures(),
  site?: SiteDefinition,
) {
  return new RuleEngine({ document, rules, features, site });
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

  it('unlocks scrolling for overlay rules that declare it', () => {
    document.body.innerHTML = '<div class="login-popup">login</div>';
    engine([
      makeRule({ selector: '.login-popup', action: 'removeOverlay', unlockScroll: true }),
    ]).apply();
    expect(document.documentElement.hasAttribute('data-wumen-scroll')).toBe(true);
  });

  it('does not unlock scrolling when the rule does not request it', () => {
    document.body.innerHTML = '<div class="login-popup">login</div>';
    engine([makeRule({ selector: '.login-popup', action: 'removeOverlay' })]).apply();
    expect(document.documentElement.hasAttribute('data-wumen-scroll')).toBe(false);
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

describe('RuleEngine guard context', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.head.innerHTML = '';
  });

  it('skips a mask without login evidence and keeps normal modals', () => {
    document.body.innerHTML =
      '<div class="Modal-backdrop"></div><div class="Modal-wrapper" id="viewer">图片查看</div>';
    const runner = engine([
      makeRule({
        selector: '.Modal-backdrop',
        action: 'removeOverlay',
        guard: { requireLoginSignal: true, requireAny: ['.signFlowModal'] },
      }),
      makeRule({
        selector: '.Modal-wrapper',
        action: 'removeOverlay',
        guard: { requireLoginSignal: true },
      }),
    ]);
    runner.apply();

    expect(document.querySelector('.Modal-backdrop')?.hasAttribute('data-wumen-hidden')).toBe(
      false,
    );
    expect(document.getElementById('viewer')?.hasAttribute('data-wumen-hidden')).toBe(false);
  });

  it('hides an explicit login modal and its mask together', () => {
    document.body.innerHTML =
      '<div class="Modal-backdrop"></div><div class="signFlowModal">登录知乎</div>';
    const runner = engine(
      [
        makeRule({
          selector: '.signFlowModal',
          action: 'removeOverlay',
        }),
        makeRule({
          selector: '.Modal-backdrop',
          action: 'removeOverlay',
          guard: { requireLoginSignal: true, requireAny: ['.signFlowModal'] },
        }),
      ],
      allFeatures(),
      requireSiteById('zhihu'),
    );
    runner.apply();

    expect(document.querySelector('.signFlowModal')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.querySelector('.Modal-backdrop')?.hasAttribute('data-wumen-hidden')).toBe(true);
  });

  it('skips a rule whose match count exceeds maxMatches', () => {
    document.body.innerHTML = '<div class="item"></div>'.repeat(4);
    const runner = engine([
      makeRule({ selector: '.item', action: 'hide', guard: { maxMatches: 3 } }),
    ]);
    const run = runner.apply();

    expect(document.querySelectorAll('[data-wumen-hidden]')).toHaveLength(0);
    expect(run.degradations).toEqual([{ ruleId: 'test-rule', reason: 'matched-too-many: 4 > 3' }]);
  });

  it('never hides protected media containers', () => {
    document.body.innerHTML =
      '<div class="wrap"><video id="player"></video></div><div class="wrap" id="plain"></div>';
    const runner = engine([
      makeRule({ selector: '.wrap', action: 'hide', guard: { protect: ['#player'] } }),
    ]);
    runner.apply();

    expect(
      document.getElementById('player')?.closest('.wrap')?.hasAttribute('data-wumen-hidden'),
    ).toBe(false);
    expect(document.getElementById('plain')?.hasAttribute('data-wumen-hidden')).toBe(true);
  });

  it('suppresses login-wall hiding shortly after the user opens a login dialog', () => {
    document.body.innerHTML = '<button id="login-button">登录</button>';
    const runner = engine([
      makeRule({ selector: '.signFlowModal', action: 'removeOverlay', feature: 'login-wall' }),
    ]);
    runner.apply();

    document
      .getElementById('login-button')
      ?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    document.body.insertAdjacentHTML('beforeend', '<div class="signFlowModal">登录知乎</div>');
    runner.apply();

    expect(document.querySelector('.signFlowModal')?.hasAttribute('data-wumen-hidden')).toBe(false);
    runner.restore();
  });
});

describe('RuleEngine ownership', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.head.innerHTML = '';
  });

  it('leaves a pre-existing hidden marker untouched', () => {
    document.body.innerHTML = '<div class="login-popup" data-wumen-hidden="site-owned">login</div>';
    const runner = engine([makeRule({ selector: '.login-popup', action: 'hide' })]);
    runner.apply();
    expect(document.querySelector('.login-popup')?.getAttribute('data-wumen-hidden')).toBe(
      'site-owned',
    );

    runner.restore();
    expect(document.querySelector('.login-popup')?.getAttribute('data-wumen-hidden')).toBe(
      'site-owned',
    );
  });

  it('does not overwrite an existing #wumen-style node', () => {
    const foreign = document.createElement('style');
    foreign.id = 'wumen-style';
    foreign.textContent = '/* site style */';
    document.head.appendChild(foreign);

    document.body.innerHTML = '<div class="login-popup"></div>';
    const runner = engine([makeRule({ selector: '.login-popup' })]);
    runner.apply();

    expect(foreign.textContent).toBe('/* site style */');
    expect(document.querySelectorAll('style[id^="wumen-style"]')).toHaveLength(2);

    runner.restore();
    expect(document.getElementById('wumen-style')).toBe(foreign);
  });

  it('keeps a site change made after enhancement removed instead of clobbering it', () => {
    document.body.innerHTML = '<div class="login-popup"></div>';
    const runner = engine([makeRule({ selector: '.login-popup' })]);
    runner.apply();

    const popup = document.querySelector('.login-popup');
    popup?.setAttribute('data-wumen-hidden', 'site-changed');
    runner.restore();

    expect(popup?.getAttribute('data-wumen-hidden')).toBe('site-changed');
  });

  it('releases a node once it stops matching, including after a class change', () => {
    document.body.innerHTML = '<div class="sponsored">广告 · 推广</div>';
    const runner = engine([
      makeRule({
        selector: '.sponsored',
        action: 'filterSponsoredContent',
        textPatterns: ['广告'],
      }),
    ]);
    runner.apply();
    const item = document.querySelector('.sponsored');
    expect(item?.hasAttribute('data-wumen-hidden')).toBe(true);

    item?.setAttribute('class', 'normal-card');
    item?.append(' 普通内容');
    runner.apply();
    expect(item?.hasAttribute('data-wumen-hidden')).toBe(false);
  });

  it('drops ownership when a node is removed and re-inserted', () => {
    document.body.innerHTML = '<div class="login-popup"></div>';
    const runner = engine([makeRule({ selector: '.login-popup' })]);
    runner.apply();

    const popup = document.querySelector('.login-popup');
    popup?.remove();
    runner.apply();
    expect(popup?.hasAttribute('data-wumen-hidden')).toBe(false);

    document.body.append(popup as Element);
    runner.apply();
    expect(popup?.getAttribute('data-wumen-hidden')).toBe('test-rule');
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
    expect(runner.apply()).toEqual({ applied: 0, matchedByRule: [], errors: [], degradations: [] });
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
