import { execFileSync } from 'node:child_process';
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

it('keeps acceptance features synchronized with all runtime sites', () => {
  const capabilities = JSON.parse(
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        "import {capabilities} from './scripts/acceptance-matrix.mjs'; console.log(JSON.stringify(capabilities))",
      ],
      { encoding: 'utf8' },
    ),
  );
  expect(capabilities).toEqual(
    Object.fromEntries(SITE_DEFINITIONS.map((site) => [site.id, site.capabilities])),
  );
});
