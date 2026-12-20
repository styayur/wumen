import { invitationRules, validateInvitations } from './invitations';

// Build-time policy. An operation belongs to a reviewed combination of site,
// context and evidence. No network rules, selectors or executable expressions.
const vetoes = [
  'private-route',
  'challenge',
  'access-limit',
  'manual',
  'form',
  'navigation',
  'media',
] as const;
const base = {
  schema: 1,
  vetoes,
  rollback: 'restore-and-pause',
  verify: 'public-content-and-login',
} as const;
import { rail } from './rail';
export const registry = [
  ...invitationRules.map((rule) => ({
    ...base,
    id: rule.id,
    revision: rule.version,
    site: 'linkedin' as const,
    context: rule.page,
    discover: rule.surface,
    require: [rule.guard, rule.heading, ...rule.actions],
    operation: rule.operation,
    budgetMs: rule.budgetMs,
    fixture: rule.fixture,
    source: 'public-linkedin-2026-12-20',
  })),
  rail,
] as const;

// Compare data properties directly so even a nested accessor is never invoked.
// The registry is compiled locally. Extending it requires a source change.
function equalData(value: unknown, expected: unknown): boolean {
  if (typeof expected !== 'object' || !expected) return Object.is(value, expected);
  if (
    typeof value !== 'object' ||
    !value ||
    Object.getPrototypeOf(value) !== Object.getPrototypeOf(expected)
  )
    return false;
  const keys = Reflect.ownKeys(expected);
  if (Reflect.ownKeys(value).length !== keys.length) return false;
  return keys.every((key) => {
    const prop = Object.getOwnPropertyDescriptor(value, key);
    return (
      prop && Object.hasOwn(prop, 'value') && equalData(prop.value, Reflect.get(expected, key))
    );
  });
}
export function verifyRegistry(candidate: unknown) {
  validateInvitations(invitationRules);
  if (!equalData(candidate, registry)) throw new Error('Unreviewed packaged capability');
  const ids = new Set<string>();
  for (const rule of registry) {
    const protectedByPolicy = equalData(rule.vetoes, [
      'private-route',
      'challenge',
      'access-limit',
      'manual',
      'form',
      'navigation',
      'media',
    ]);
    if (
      !protectedByPolicy ||
      rule.verify !== 'public-content-and-login' ||
      rule.rollback !== 'restore-and-pause' ||
      !['linkedin', 'threads'].includes(rule.site) ||
      !rule.source.startsWith('public-' + rule.site + '-')
    )
      throw new Error('Incomplete policy');
    if (
      rule.site === 'threads' &&
      (!equalData(rule.require, [
        'public-post',
        'separate-login',
        'localized-pitch',
        'instagram-action',
        'isolated-column',
      ]) ||
        rule.context !== 'public-desktop' ||
        rule.operation !== 'collapse-optional-rail' ||
        rule.discover !== 'sticky-rail' ||
        rule.minWidth < 1000 ||
        rule.controlCount !== 2)
    )
      throw new Error('Rail guard mismatch');
    if (
      !Number.isSafeInteger(rule.revision) ||
      rule.revision < 1 ||
      ids.has(rule.id) ||
      rule.budgetMs < 1 ||
      rule.budgetMs > 20 ||
      !rule.require.length ||
      !/^[a-z-]+\.html$/.test(rule.fixture)
    )
      throw new Error('Invalid packaged rule');
    ids.add(rule.id);
  }
}
