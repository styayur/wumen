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
    const runner = engine([makeRule({ selector: '.login-popup', action: 'removeOverlay' })]);
    const run = runner.apply();

    const popup = document.querySelector('.login-popup');
    // The value carries the instance id so the stylesheet only affects nodes
    // this instance owns.
    expect(popup?.getAttribute('data-wumen-hidden')).toBe(`${runner.getInstanceId()}:test-rule`);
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
    const runner = engine([
      makeRule({
        selector: '.sponsored',
        action: 'filterSponsoredContent',
        textPatterns: ['广告'],
      }),
    ]);
    const run = runner.apply();
    const [ordinary, sponsored] = Array.from(document.querySelectorAll('.sponsored'));
    expect(ordinary?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(sponsored?.getAttribute('data-wumen-hidden')).toBe(
      `${runner.getInstanceId()}:test-rule`,
    );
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

  it('processes maxMatches in bounded batches instead of skipping the rule', () => {
    document.body.innerHTML = '<div class="item"></div>'.repeat(4);
    const runner = engine([
      makeRule({ selector: '.item', action: 'hide', guard: { maxMatches: 3 } }),
    ]);
    const run = runner.apply();

    expect(document.querySelectorAll('[data-wumen-hidden]')).toHaveLength(3);
    expect(run.degradations).toEqual([
      {
        ruleId: 'test-rule',
        kind: 'limit',
        reason: 'matched-too-many: 4 effective > 3, processed 3',
      },
    ]);
    expect(run.errors).toEqual([]);

    const second = runner.apply();
    expect(document.querySelectorAll('[data-wumen-hidden]')).toHaveLength(4);
    expect(second.degradations).toEqual([]);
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

describe('RuleEngine login intent', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.head.innerHTML = '';
  });

  function focus(element: Element | null | undefined): void {
    element?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  }

  it('ignores a search box focus and keeps hiding the login wall', () => {
    document.body.innerHTML =
      '<div class="SiteHeader"><input id="header-search" type="search" placeholder="搜索" /><button>登录</button></div>' +
      '<div class="signFlowModal" id="login-modal">登录知乎</div>' +
      '<div class="LoginGuide" id="login-banner">登录查看更多精彩内容</div>';
    const runner = engine(
      [
        makeRule({ selector: '.signFlowModal', action: 'removeOverlay', feature: 'login-wall' }),
        makeRule({ selector: '.LoginGuide', action: 'hideBanner', feature: 'login-wall' }),
      ],
      allFeatures(),
      requireSiteById('zhihu'),
    );
    runner.apply();

    focus(document.getElementById('header-search'));
    document.body.insertAdjacentHTML('beforeend', '<div id="noise"></div>');
    runner.apply();

    expect(document.getElementById('login-modal')?.hasAttribute('data-wumen-hidden')).toBe(true);
    expect(document.getElementById('login-banner')?.hasAttribute('data-wumen-hidden')).toBe(true);
    runner.restore();
  });

  it('scopes a typing window to the login form being used', () => {
    document.body.innerHTML =
      '<div class="signFlowModal" id="login-modal"><form class="signFlow">' +
      '<input id="login-phone" type="tel" placeholder="手机号" />' +
      '<input id="login-password" type="password" placeholder="密码" />' +
      '</form></div>' +
      '<div class="LoginGuide" id="login-banner">登录查看更多精彩内容</div>';
    const runner = engine(
      [
        makeRule({ selector: '.signFlowModal', action: 'removeOverlay', feature: 'login-wall' }),
        makeRule({ selector: '.LoginGuide', action: 'hideBanner', feature: 'login-wall' }),
      ],
      allFeatures(),
      requireSiteById('zhihu'),
    );

    focus(document.getElementById('login-password'));
    runner.apply();

    expect(document.getElementById('login-modal')?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(document.getElementById('login-banner')?.hasAttribute('data-wumen-hidden')).toBe(true);
    runner.restore();
  });

  it('keeps every login surface when the user clicks a login trigger', () => {
    document.body.innerHTML =
      '<div class="signFlowModal" id="login-modal">登录知乎</div>' +
      '<div class="LoginGuide" id="login-banner">登录查看更多精彩内容</div>' +
      '<button id="login-button">登录</button>';
    const runner = engine(
      [
        makeRule({ selector: '.signFlowModal', action: 'removeOverlay', feature: 'login-wall' }),
        makeRule({ selector: '.LoginGuide', action: 'hideBanner', feature: 'login-wall' }),
      ],
      allFeatures(),
      requireSiteById('zhihu'),
    );

    document.getElementById('login-button')?.dispatchEvent(new Event('click', { bubbles: true }));
    runner.apply();

    expect(document.getElementById('login-modal')?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(document.getElementById('login-banner')?.hasAttribute('data-wumen-hidden')).toBe(false);
    runner.restore();
  });

  it('scopes a typing window for the xiaohongshu login container', () => {
    document.body.innerHTML =
      '<div class="login-container" id="login-container">' +
      '<input id="login-account" type="tel" placeholder="手机号" />' +
      '</div>' +
      '<div class="comments-area"><textarea id="comment-box"></textarea></div>';
    const runner = engine(
      [makeRule({ selector: '.login-container', action: 'removeOverlay', feature: 'login-wall' })],
      allFeatures(),
      requireSiteById('xiaohongshu'),
    );

    focus(document.getElementById('login-account'));
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div class="login-container" id="other">另一处登录</div>',
    );
    runner.apply();

    // The window opened by typing protects only the container being used; the
    // same selector elsewhere still gets hidden.
    expect(document.getElementById('login-container')?.hasAttribute('data-wumen-hidden')).toBe(
      false,
    );
    expect(document.getElementById('other')?.hasAttribute('data-wumen-hidden')).toBe(true);
    runner.restore();
  });

  it('ignores a comment box on xiaohongshu', () => {
    document.body.innerHTML =
      '<div class="comments-area"><textarea id="comment-box"></textarea></div>' +
      '<div class="login-container" id="login-container">登录小红书</div>';
    const runner = engine(
      [makeRule({ selector: '.login-container', action: 'removeOverlay', feature: 'login-wall' })],
      allFeatures(),
      requireSiteById('xiaohongshu'),
    );

    focus(document.getElementById('comment-box'));
    runner.apply();
    expect(document.getElementById('login-container')?.hasAttribute('data-wumen-hidden')).toBe(
      true,
    );
    runner.restore();
  });

  it('arms a scoped window through a generic login form without a site definition', () => {
    document.body.innerHTML =
      '<form class="login-form" id="login-form">' +
      '<input id="account" type="tel" /><input id="password" type="password" />' +
      '</form>' +
      '<div class="LoginGuide" id="login-banner">登录查看更多精彩内容</div>';
    const runner = engine([
      makeRule({ selector: '.login-form', action: 'removeOverlay', feature: 'login-wall' }),
      makeRule({ selector: '.LoginGuide', action: 'hideBanner', feature: 'login-wall' }),
    ]);

    focus(document.getElementById('password'));
    runner.apply();

    expect(document.getElementById('login-form')?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(document.getElementById('login-banner')?.hasAttribute('data-wumen-hidden')).toBe(true);
    runner.restore();
  });

  it('does not arm a window for a password field outside any login container', () => {
    document.body.innerHTML =
      '<div id="random-widget"><input id="password" type="password" /></div>' +
      '<div class="signFlowModal" id="login-modal">登录知乎</div>';
    const runner = engine(
      [makeRule({ selector: '.signFlowModal', action: 'removeOverlay', feature: 'login-wall' })],
      allFeatures(),
      requireSiteById('zhihu'),
    );

    focus(document.getElementById('password'));
    runner.apply();
    expect(document.getElementById('login-modal')?.hasAttribute('data-wumen-hidden')).toBe(true);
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
    expect(item?.getAttribute('data-wumen-hidden')).toBe(`${runner.getInstanceId()}:test-rule`);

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
    expect(popup?.getAttribute('data-wumen-hidden')).toBe(`${runner.getInstanceId()}:test-rule`);
  });
});

describe('RuleEngine instance scoping', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.head.innerHTML = '';
  });

  it('scopes the stylesheet to the instance-owned values only', () => {
    document.body.innerHTML =
      '<style id="wumen-style">[data-wumen-hidden]{opacity:0}</style>' +
      '<div class="login-popup" id="owned"></div>' +
      '<div class="login-popup" id="site-owned" data-wumen-hidden="site"></div>';
    const runner = engine([makeRule({ selector: '.login-popup' })]);
    runner.apply();

    // The engine's own stylesheet is located by its owner attribute; the site's
    // #wumen-style node keeps its id and content.
    const css =
      document.querySelector(`style[data-wumen-owner="${runner.getInstanceId()}"]`)?.textContent ??
      '';
    expect(css).toContain(`[data-wumen-hidden^="${runner.getInstanceId()}:"]`);
    expect(css).not.toContain('[data-wumen-hidden]{');

    runner.restore();
    // Engine-owned markers are fully reverted; the site's own marker stays.
    expect(document.getElementById('owned')?.hasAttribute('data-wumen-hidden')).toBe(false);
    expect(document.getElementById('site-owned')?.getAttribute('data-wumen-hidden')).toBe('site');
    // The site's own style node is untouched.
    expect(document.getElementById('wumen-style')?.textContent).toBe(
      '[data-wumen-hidden]{opacity:0}',
    );
  });

  it('never writes over a site-owned data-wumen-copy marker', () => {
    document.body.innerHTML =
      '<div class="article" data-wumen-copy="site-flag"><span id="text">hello</span></div>';
    const runner = engine([makeRule({ selector: '.article', action: 'restoreCopy' })]);
    runner.apply();

    expect(document.querySelector('.article')?.getAttribute('data-wumen-copy')).toBe('site-flag');

    runner.restore();
    expect(document.querySelector('.article')?.getAttribute('data-wumen-copy')).toBe('site-flag');
  });

  it('never writes over a site-owned data-wumen-scroll marker', () => {
    document.body.innerHTML = '<div class="login-popup" data-wumen-overlay>login</div>';
    document.documentElement.setAttribute('data-wumen-scroll', 'site-state');
    const runner = engine([
      makeRule({ selector: '.login-popup', action: 'removeOverlay', unlockScroll: true }),
    ]);
    runner.apply();

    expect(document.documentElement.getAttribute('data-wumen-scroll')).toBe('site-state');

    runner.restore();
    expect(document.documentElement.getAttribute('data-wumen-scroll')).toBe('site-state');
  });

  it('isolates two instances sharing one document', () => {
    document.body.innerHTML = '<div class="login-popup" id="target"></div>';
    const first = engine([makeRule({ id: 'rule-a', selector: '.login-popup' })]);
    first.apply();

    const target = document.getElementById('target') as Element;
    expect(target.getAttribute('data-wumen-hidden')).toBe(`${first.getInstanceId()}:rule-a`);

    const second = engine([makeRule({ id: 'rule-b', selector: '.login-popup' })]);
    second.apply();
    // The second instance must not clobber the first instance's marker.
    expect(target.getAttribute('data-wumen-hidden')).toBe(`${first.getInstanceId()}:rule-a`);
    expect(second.getRuleStats()).toEqual([]);
    expect(document.querySelectorAll('style[data-wumen-owner]')).toHaveLength(2);

    first.restore();
    second.apply();
    expect(target.getAttribute('data-wumen-hidden')).toBe(`${second.getInstanceId()}:rule-b`);

    second.restore();
    expect(target.hasAttribute('data-wumen-hidden')).toBe(false);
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

  it('never intercepts copy inside a site-owned data-wumen-copy marker', () => {
    document.body.innerHTML =
      '<div class="article"><span id="ours">hello</span></div>' +
      '<div id="foreign" data-wumen-copy="site-flag"><span id="theirs">world</span></div>';
    const runner = engine([makeRule({ selector: '.article', action: 'restoreCopy' })]);
    runner.apply();

    const reached: string[] = [];
    document.addEventListener('copy', () => reached.push('document'));

    document.getElementById('theirs')?.dispatchEvent(new Event('copy', { bubbles: true }));
    expect(reached).toEqual(['document']);

    reached.length = 0;
    document.getElementById('ours')?.dispatchEvent(new Event('copy', { bubbles: true }));
    expect(reached).toEqual([]);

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
