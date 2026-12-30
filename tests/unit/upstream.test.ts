import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { UPSTREAM_REFERENCES } from '@/shared/upstream';

it('keeps the bilingual panel and published upstream revisions in sync', () => {
  const sources = readFileSync('docs/REFERENCES.md', 'utf8').split('\n');
  const licenses = readFileSync('docs/THIRD_PARTY_LICENSES.md', 'utf8');
  const urls = new Set<string>();
  for (const reference of UPSTREAM_REFERENCES) {
    const { name, url, revision, usageZh, usageEn } = reference;
    expect(urls.has(url), name).toBe(false);
    urls.add(url);
    expect(new URL(url).protocol, name).toBe('https:');
    expect(usageZh.trim(), name).toBeTruthy();
    expect(usageEn.trim(), name).toBeTruthy();
    expect(
      sources.find((line) => line.includes(`](${url})`)),
      name,
    ).toContain(revision);
    expect(licenses, name).toContain(revision.slice(0, 10));
  }
});

it('pins the MyDouyin design study without marking it as a rule conversion', () => {
  const reference = UPSTREAM_REFERENCES.find(({ name }) => name === 'margbug01/MyDouyin');
  expect(reference?.license).toBe('Apache-2.0');
  expect(reference?.revision).toMatch(/^[a-f0-9]{40}$/);
  expect(reference?.adapted).toBeFalsy();
  const study = readFileSync('docs/research/CONTINUITY.md', 'utf8');
  for (const file of [
    'internal/core/mode_douyin.go',
    'internal/core/mode_douyin_1459_test.go',
    'ios/MyDouyin/Core/ModeRegistry.swift',
  ]) {
    expect(study).toContain(`${reference?.url}/blob/${reference?.revision}/${file}`);
  }
});
