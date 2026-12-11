import type { FeatureFlags, Rule, SiteId } from '@/shared/types';

export function allFeatures(overrides: Partial<FeatureFlags> = {}): FeatureFlags {
  return {
    'login-wall': true,
    ads: true,
    'app-prompt': true,
    copy: true,
    video: true,
    recommend: false,
    live: true,
    player: true,
    ...overrides,
  };
}

export function makeRule(overrides: Partial<Rule> = {}): Rule {
  const platform: SiteId = overrides.platform ?? 'zhihu';
  return {
    id: overrides.id ?? 'test-rule',
    platform,
    feature: overrides.feature ?? 'login-wall',
    description: overrides.description ?? 'test rule',
    selector: overrides.selector ?? '.target',
    action: overrides.action ?? 'hide',
    confidence: overrides.confidence ?? 'high',
    priority: overrides.priority ?? 50,
    enabledByDefault: overrides.enabledByDefault ?? true,
    source: overrides.source ?? 'test',
    version: overrides.version ?? '0.1.0',
    ...overrides,
  };
}

export interface FakeStorageArea {
  data: Map<string, unknown>;
  get(keys: string | string[] | Record<string, unknown> | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export function createFakeStorage(): FakeStorageArea {
  const data = new Map<string, unknown>();
  return {
    data,
    async get(keys) {
      if (typeof keys === 'string') {
        return data.has(keys) ? { [keys]: data.get(keys) } : {};
      }
      if (Array.isArray(keys)) {
        const result: Record<string, unknown> = {};
        for (const key of keys) {
          if (data.has(key)) {
            result[key] = data.get(key);
          }
        }
        return result;
      }
      return {};
    },
    async set(items) {
      for (const [key, value] of Object.entries(items)) {
        data.set(key, value);
      }
    },
    async remove(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        data.delete(key);
      }
    },
  };
}
