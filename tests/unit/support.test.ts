import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { SITE_DEFINITIONS } from '@/shared/sites';

it('keeps every advertised support tier in sync with release policy', () => {
  const policy = JSON.parse(readFileSync('scripts/site-support.json', 'utf8'));
  expect(policy).toEqual(
    Object.fromEntries(SITE_DEFINITIONS.map((site) => [site.id, site.status])),
  );
  for (const id of ['zhihu', 'xiaohongshu', 'rednote', 'bilibili'])
    expect(['stable', 'beta']).toContain(policy[id]);
});
