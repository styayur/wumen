import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RuleEngine } from '@/core/rule-engine';
import { SITE_DEFINITIONS, requireSiteById } from '@/shared/sites';
import type { SiteId } from '@/shared/types';
import { allFeatures } from '../helpers';

const proof: Record<SiteId, string> = {
  zhihu: '<div class="RichText">Answer</div>',
  xiaohongshu: '<div class="note-item">Note</div>',
  douyin: '<div data-e2e="video-desc">Clip</div>',
  bilibili: '<div class="bili-video-card">Video</div>',
  weibo: '<div class="WB_text">Weibo</div>',
  rednote: '<div class="note-content">Note</div>',
  threads: '<a href="/@test/post/abc">Post</a>',
  instagram: '<a href="/p/abc/">Photo</a>',
  reddit: '<shreddit-post permalink="/r/space/comments/abc"></shreddit-post>',
  x: '<article data-testid="tweet"><time>Today</time></article>',
  facebook: '<div role="article">Public</div>',
  pinterest: '<a href="/pin/1"><img alt="Pin"></a>',
  quora: '<article><p itemprop="text">Answer</p></article>',
  tiktok: '<video></video>',
  linkedin: '<article>Public update</article>',
  youtube: '<ytd-watch-flexy><video></video></ytd-watch-flexy>',
  medium: '<article><p>Story</p></article>',
};
let engine: RuleEngine;
const offer = '<h2>Sign up to see more</h2><button>Sign up</button>';
const hidden = 'data-wumen-hidden';
const setup = (id: SiteId, html: string, route = '', allow = true) => {
  const site = requireSiteById(id);
  document.body.innerHTML =
    '<nav><a href="/login">Log in</a></nav><main>' + proof[id] + '</main>' + html;
  engine = new RuleEngine({
    document,
    site,
    url: site.homepage + route,
    features: allFeatures(),
    allows: () => allow,
  });
  engine.apply();
};
beforeEach(() => {
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([
    new DOMRect(0, 0, 200, 40),
  ] as unknown as DOMRectList);
});
afterEach(() => {
  engine?.restore();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});
describe('static promotions without dialogs or close buttons', () => {
  it.each(SITE_DEFINITIONS.map((s) => s.id))(
    'suppresses dedicated %s promotions and recovers native content',
    (id) => {
      setup(
        id,
        '<aside>' +
          offer +
          '</aside><section data-promoted="app">Better on the app <button>Get the app</button></section>',
      );
      expect(document.querySelectorAll('[' + hidden + ']')).toHaveLength(2);
      expect(document.querySelector('nav a')!.closest('[' + hidden + ']')).toBeNull();
      expect(document.querySelector('main [' + hidden + '],[data-wumen-scroll]')).toBeNull();
      const initial = document.body.innerHTML;
      engine.apply();
      expect(document.body.innerHTML).toBe(initial);
      document.querySelector('main')!.remove();
      engine.apply();
      expect(document.querySelector('[' + hidden + ']')).toBeNull();
    },
  );
  it('distinguishes fixed bottom, floating and in-feed slots from normal navigation and user text', () => {
    setup(
      'x',
      '<div style="position:fixed;bottom:0">Don’t miss what’s happening<button>Sign up</button></div><div style="position:sticky;top:0">Join the community<button>Join now</button></div><section>' +
        offer +
        '</section><article>' +
        offer +
        '</article><aside><button>Sign up</button></aside>',
    );
    expect(
      engine
        .getRuleStats()
        .map((x) => x.ruleId)
        .sort(),
    ).toEqual(['x-static-bottom', 'x-static-floating', 'x-static-inline']);
    expect(document.querySelector('article[' + hidden + '],aside[' + hidden + ']')).toBeNull();
  });
  it('does not take over a borrowed slot or a real access gate', () => {
    const extras = [
      '<input type="password">',
      '<iframe></iframe>',
      '<a href="/help">Support</a>',
      '<article>Story</article>',
      'Subscribe to read',
      'Verify your age',
      '安全验证',
      '此內容需要會員',
      '<form></form>',
      '<nav>Menu</nav>',
      '<video></video>',
    ];
    setup(
      'facebook',
      extras.map((extra) => '<aside>' + offer + extra + '</aside>').join('') +
        '<aside data-wumen-hidden="website">' +
        offer +
        '</aside>',
    );
    expect(document.querySelectorAll('[' + hidden + ']')).toHaveLength(1);
    expect(document.querySelector('[' + hidden + ']')!.getAttribute(hidden)).toBe('website');
  });
  it('respects the existing site gate and routes with no public browsing intent', () => {
    setup('zhihu', '<aside>' + offer + '</aside>', '', false);
    expect(document.querySelector('[' + hidden + ']')).toBeNull();
    engine.restore();
    setup('reddit', '<aside>' + offer + '</aside>', 'login/');
    expect(document.querySelector('[' + hidden + ']')).toBeNull();
  });
  it('does not keep detached nodes or hide recycled normal content', () => {
    setup('threads', '<section>' + offer + '</section>');
    const slot = document.querySelector('section')!;
    const batch = { attributes: new Map(), text: [], added: [], removed: [], parents: [] };
    expect(slot.hasAttribute(hidden)).toBe(true);
    slot.remove();
    engine.apply({ ...batch, removed: [slot] });
    expect(slot.hasAttribute(hidden)).toBe(false);
    expect(engine.getOwnedAttributeCount()).toBe(0);
    slot.innerHTML = '<p>About this page</p><button>Sign up</button>';
    document.body.append(slot);
    engine.apply({ ...batch, added: [slot] });
    expect(slot.hasAttribute(hidden)).toBe(false);
    const p = slot.querySelector('p')!;
    p.textContent = 'Sign up to see more';
    engine.apply({ ...batch, text: [p] });
    expect(slot.hasAttribute(hidden)).toBe(true);
    slot.innerHTML = '<a href="/about">About</a>';
    engine.apply({ ...batch, parents: [slot] });
    expect(slot.hasAttribute(hidden)).toBe(false);
    expect(engine.getOwnedAttributeCount()).toBe(0);
  });
  it('keeps a user-opened registration panel and preserves active controls', () => {
    setup('threads', '');
    document
      .querySelector('nav a')!
      .dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    document.body.insertAdjacentHTML('beforeend', '<aside>' + offer + '</aside>');
    engine.apply();
    expect(document.querySelector('[' + hidden + ']')).toBeNull();
  });
});

describe('page-local safety budgets', () => {
  it('releases a classifier on overload and leaves independent rules active', () => {
    setup(
      'threads',
      '<section data-promoted="app">Better on the app <button>Get the app</button></section>',
    );
    expect(document.querySelector('section')!.hasAttribute(hidden)).toBe(true);
    const root = document.createElement('div');
    root.innerHTML =
      '<section data-promoted="app">Better on the app <button>Get the app</button></section>';
    root.innerHTML =
      root.innerHTML.repeat(130) +
      '<div role="dialog" aria-modal="true">Join Threads<button>Continue with Instagram</button></div>';
    document.body.append(root);
    const report = engine.apply({
      added: [root],
      removed: [],
      attributes: new Map(),
      parents: [document.body],
      text: [],
    });
    expect(report.degradations).toContainEqual({
      ruleId: 'static-promotion',
      kind: 'limit',
      reason: 'candidate-limit',
    });
    expect(document.querySelector('section[data-wumen-hidden]')).toBeNull();
    expect(document.querySelector('[role=dialog]')!.hasAttribute(hidden)).toBe(true);
    expect(engine.apply().degradations).toEqual(report.degradations);
    engine.restore();
    expect(document.querySelector('[data-wumen-hidden]')).toBeNull();
  });
  it('rolls back a failed static pass without serializing exception text', () => {
    setup(
      'threads',
      '<section data-promoted="app">Better on the app <button>Get the app</button></section>',
    );
    const broken = document.createElement('div');
    document.body.append(broken);
    vi.spyOn(broken, 'matches').mockImplementation(() => {
      throw new Error('sensitive page text');
    });
    const result = engine.apply({
      added: [],
      removed: [],
      parents: [],
      text: [broken],
      attributes: new Map(),
    });
    expect(result.errors).toEqual(['static-promotion: rule-error']);
    expect(document.querySelector('[data-wumen-hidden]')).toBeNull();
  });
});
