import { describe, expect, it } from 'vitest';
import { getRulesForSite } from '@/adapters';
import {
  adaptLegacyRule,
  isBilibiliProceduralHideRule,
  RuleRegistry,
  validateRuleSpec,
  type BilibiliProceduralHideRuleSpec,
  type RuleSpec,
} from '@/core/rule-spec';
import { SITE_DEFINITIONS } from '@/shared/sites';
import type { Rule, RuleAction } from '@/shared/types';

const native = {
  id: 'bilibili-live-cards',
  siteId: 'bilibili',
  featureId: 'live',
  pageTypes: ['home', 'search', 'feed'],
  match: { selector: '.feed-card, .bili-video-card', predicate: 'bilibili-live-card' },
  protect: { selectors: ['#bilibili-player', 'video'] },
  action: { kind: 'procedural-hide' },
  priority: 35,
  confidence: 'high',
  source: { name: 'wumen:observed', version: '0.5.0-alpha.1' },
  lifecycle: 'page',
  reversible: true,
} as const satisfies RuleSpec;

const fullRule: Rule = {
  id: 'bilibili-all-legacy-fields',
  platform: 'bilibili',
  feature: 'recommend',
  description: 'Legacy sponsored card filter',
  selector: '.card:has([data-sponsored])',
  action: 'filterSponsoredContent',
  confidence: 'medium',
  priority: 35,
  enabledByDefault: false,
  exceptions: ['.exception'],
  source: 'fixture@abcdef / wumen:observed',
  version: '0.4.0',
  textPatterns: ['广告', 'Sponsored'],
  unlockScroll: false,
  guard: {
    requireAny: ['.feed'],
    requireLoginSignal: false,
    maxMatches: 4,
    protect: ['video'],
  },
  sideEffects: 'Only hide labeled content',
};

describe('adaptLegacyRule', () => {
  it('retains every legacy field, without narrowing its page coverage', () => {
    const spec = adaptLegacyRule(fullRule);
    expect(spec).toStrictEqual({
      id: fullRule.id,
      siteId: fullRule.platform,
      featureId: fullRule.feature,
      description: fullRule.description,
      pageTypes: [
        'unknown',
        'home',
        'search',
        'detail',
        'player',
        'live',
        'login',
        'feed',
        'profile',
      ],
      match: {
        selector: fullRule.selector,
        exceptions: fullRule.exceptions,
        textPatterns: fullRule.textPatterns,
      },
      action: { kind: 'legacy-dom', action: fullRule.action, unlockScroll: false },
      priority: fullRule.priority,
      confidence: fullRule.confidence,
      enabledByDefault: false,
      guard: fullRule.guard,
      source: { name: fullRule.source, version: fullRule.version },
      lifecycle: 'page',
      reversible: true,
      sideEffects: fullRule.sideEffects,
    });
    expect(spec.guard?.protect).not.toBe(fullRule.guard?.protect);
    expect(isBilibiliProceduralHideRule(spec)).toBe(false);
  });

  it.each<RuleAction>([
    'hide',
    'removeOverlay',
    'restoreScroll',
    'restoreSelection',
    'restoreCopy',
    'hideBanner',
    'filterSponsoredContent',
  ])('keeps %s as a legacy-engine action', (action) => {
    expect(adaptLegacyRule({ ...fullRule, action }).action).toEqual({
      kind: 'legacy-dom',
      action,
      unlockScroll: false,
    });
  });

  it('retains explicit empty arrays and guard objects but omits undefined options in JSON', () => {
    const spec = adaptLegacyRule({
      ...fullRule,
      textPatterns: [],
      exceptions: [],
      unlockScroll: undefined,
      guard: { maxMatches: undefined },
      sideEffects: undefined,
    });
    expect(spec.match).toEqual({ selector: fullRule.selector, exceptions: [], textPatterns: [] });
    expect(spec.action).not.toHaveProperty('unlockScroll');
    expect(spec.guard).toStrictEqual({});
    expect(spec).not.toHaveProperty('sideEffects');
    expect(JSON.parse(JSON.stringify(spec))).toStrictEqual(spec);
  });

  it('rejects unmodeled legacy fields rather than dropping them', () => {
    const unsupportedRule = { ...fullRule, added: 'unmapped' };
    const unsupportedGuard = { ...fullRule.guard, added: 'unmapped' };
    expect(() => adaptLegacyRule(unsupportedRule)).toThrow(/legacy rule.*unmapped/);
    expect(() => adaptLegacyRule({ ...fullRule, guard: unsupportedGuard })).toThrow(
      /legacy guard.*unmapped/,
    );
  });

  it('adapts and registers the entire shipped legacy catalog', () => {
    const original = SITE_DEFINITIONS.flatMap(({ id }) => getRulesForSite(id));
    const registry = new RuleRegistry(original.map((rule) => adaptLegacyRule(rule)));
    expect(registry.list()).toHaveLength(original.length);
    expect(registry.list({ featureId: 'recommend' })).toHaveLength(SITE_DEFINITIONS.length);
  });
});

describe('validateRuleSpec', () => {
  it('accepts the native contract and its JSON round trip', () => {
    const parsed: unknown = JSON.parse(JSON.stringify(native));
    validateRuleSpec(parsed);
    expect(isBilibiliProceduralHideRule(parsed)).toBe(true);
    expect(parsed).toStrictEqual(native);
  });

  it.each([
    [{ id: '  ' }, 'id'],
    [{ siteId: 'example' }, 'siteId'],
    [{ siteId: 'weibo' }, 'featureId'],
    [{ featureId: 'not-a-feature' }, 'featureId'],
    [{ featureId: 'copy' }, 'featureId'],
    [{ pageTypes: [] }, 'pageTypes'],
    [{ pageTypes: ['home', 'other'] }, 'pageTypes[1]'],
    [{ pageTypes: ['home', 'home'] }, 'pageTypes[1]'],
    [{ pageTypes: Array(1) }, 'pageTypes'],
    [{ match: { ...native.match, selector: ' ' } }, 'match.selector'],
    [{ match: { ...native.match, selector: '[' } }, 'match.selector'],
    [{ match: { ...native.match, predicate: () => true } }, 'match.predicate'],
    [{ protect: undefined }, 'protect'],
    [{ protect: { selectors: [] } }, 'protect.selectors'],
    [{ protect: { selectors: ['['] } }, 'protect.selectors[0]'],
    [{ priority: Infinity }, 'priority'],
    [{ priority: 1.5 }, 'priority'],
    [{ confidence: 'unknown' }, 'confidence'],
    [{ source: { ...native.source, name: '' } }, 'source.name'],
    [{ source: { ...native.source, version: '' } }, 'source.version'],
    [{ action: { kind: 'remove' } }, 'action.kind'],
    [{ action: { kind: 'procedural-hide', action: 'removeOverlay' } }, 'action.action'],
    [{ guard: { maxMatches: 5 } }, 'rule.guard'],
    [{ lifecycle: 'session' }, 'lifecycle'],
    [{ reversible: false }, 'reversible'],
  ])('rejects native patch %j at %s', (patch, field) => {
    expect(() => validateRuleSpec({ ...native, ...patch })).toThrow(`Invalid RuleSpec ${field}:`);
  });

  it.each([
    [{ exceptions: ['['] }, 'match.exceptions[0]'],
    [{ textPatterns: [''] }, 'match.textPatterns[0]'],
    [{ guard: { protect: ['['] } }, 'rule.guard.protect[0]'],
    [{ guard: { requireAny: [''] } }, 'rule.guard.requireAny[0]'],
    [{ guard: { requireLoginSignal: 'true' } }, 'rule.guard.requireLoginSignal'],
    [{ guard: { maxMatches: 0 } }, 'rule.guard.maxMatches'],
    [{ guard: { maxMatches: 2.5 } }, 'rule.guard.maxMatches'],
    [{ guard: { maxMatches: Infinity } }, 'rule.guard.maxMatches'],
    [{ feature: 'player' }, 'featureId'],
  ])('rejects legacy patch %j at %s', (patch, field) => {
    expect(() => adaptLegacyRule({ ...fullRule, ...patch } as Rule)).toThrow(
      `Invalid RuleSpec ${field}:`,
    );
  });

  it('rejects accessor properties without invoking them', () => {
    const untrusted = {
      ...native,
      get source() {
        throw new Error('must not execute');
      },
    };
    expect(() => validateRuleSpec(untrusted)).toThrow(/Invalid RuleSpec rule:.*data values/);
  });
});

describe('RuleRegistry', () => {
  it('orders by descending priority with stable ties and filters by site, feature and page', () => {
    const legacy = adaptLegacyRule(fullRule);
    const higher = { ...native, id: 'higher', priority: 60 };
    const lower = { ...native, id: 'lower', priority: -1, pageTypes: ['player'] } as const;
    const registry = new RuleRegistry([native, legacy, higher, lower]);
    expect(registry.list().map(({ id }) => id)).toEqual([
      higher.id,
      native.id,
      legacy.id,
      lower.id,
    ]);
    expect(registry.list({ siteId: 'bilibili', featureId: 'live', pageType: 'home' })).toEqual([
      higher,
      native,
    ]);
    expect(registry.list({ siteId: 'zhihu' })).toEqual([]);
    expect(registry.list({ pageType: 'unknown' })).toEqual([legacy]);
    expect(registry.get(native.id)).toStrictEqual(native);
    expect(registry.get('missing')).toBeUndefined();
  });

  it('rejects duplicate IDs across sites and variants without replacing the original', () => {
    const registry = new RuleRegistry([native]);
    expect(() =>
      registry.register(
        adaptLegacyRule({
          ...fullRule,
          id: native.id,
          platform: 'zhihu',
        }),
      ),
    ).toThrow(`Duplicate RuleSpec id: ${native.id}`);
    expect(registry.list()).toStrictEqual([native]);
  });

  it('validates new entries and keeps immutable snapshots of caller-owned data', () => {
    const registry = new RuleRegistry();
    const callerOwned: BilibiliProceduralHideRuleSpec = {
      ...native,
      protect: { selectors: [...native.protect.selectors] },
    };
    expect(() => registry.register({ ...native, priority: NaN })).toThrow(/priority/);
    expect(registry.list()).toEqual([]);
    registry.register(callerOwned);
    Reflect.set(callerOwned.protect.selectors, '0', '.changed');
    const registered = registry.get(native.id);
    expect(registered).toStrictEqual(native);
    expect(registered && isBilibiliProceduralHideRule(registered)).toBe(true);
    if (!registered || !isBilibiliProceduralHideRule(registered))
      throw new Error('missing native rule');
    expect(Object.isFrozen(registered.protect.selectors)).toBe(true);
    expect(Reflect.set(registered.protect.selectors, '0', '.changed')).toBe(false);
  });
});
