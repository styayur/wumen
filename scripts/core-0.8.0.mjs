// One maintainer-authorized distribution. This is a publication record, never
// an independent review. No flag, URL or local declaration can authorize it.
import { isDeepStrictEqual } from 'node:util';
import { api, repo } from './github-artifact.mjs';
import { fresh, verifyMerge, verifyBuilds } from './release-provenance.mjs';

export const corePolicy = 'autonomy-core-only-0.8.0';
export const exceptions = Object.freeze([
  'independent-review',
  'manual-acceptance',
  'authorized-session-evidence',
  'minimum-stable-sites',
]);
const owner = 324560549;
const repoId = 1490898098;
const number = 12;
const parent = 'd17f6120d81306293de19432b977b577ffcf45ba';
const chrome = '8bab593d77b62f36f35d2b563bb6a725413c52e89fb16b73afc1d5807bb0a501';
const firefox = 'c67d0c24a36441fc74cd5bf6b748c9f10ef65df7ae647b6837ab1fd7b5c949f3';
const beta = ['zhihu', 'xiaohongshu', 'bilibili', 'rednote'];

export function coreScope(a, support) {
  return (
    a?.policy === corePolicy &&
    a.version === '0.8.0' &&
    a.buildSha256 === chrome &&
    a.firefoxSha256 === firefox &&
    isDeepStrictEqual(a.waivers, exceptions) &&
    isDeepStrictEqual(a.scope, []) &&
    !('review' in a) &&
    !('reviewId' in a) &&
    !('reviewer' in a) &&
    Object.keys(support).length === 17 &&
    beta.every((id) => support[id] === 'beta') &&
    Object.entries(support).every(
      ([id, tier]) => tier === (beta.includes(id) ? 'beta' : 'experimental'),
    )
  );
}

export function coreRecord(head, hash) {
  return [
    'Wumen v0.8.0 · Autonomy Stable · Core only',
    '',
    'Automated publication record. The one-time exception covers independent review, manual and signed-in acceptance evidence, and the minimum number of Stable sites. These checks were not performed. No site was promoted. All other release gates apply.',
    '',
    '自动生成的发行清单。仅本次核心版豁免独立审核、人工和授权登录态验收材料，以及至少一个 Stable 站点的要求。人工项目未执行，站点等级保持 4 个 Beta、13 个 Experimental。其余门禁全部保留。',
    '',
    'Main ' + head,
    'Manifest SHA-256 ' + hash,
  ].join('\n');
}

export function verifyCoreSource(head, get = api, now = Date.now()) {
  const { pull, tree } = verifyMerge(
    'https://github.com/' + repo + '/pull/' + number,
    head,
    get,
    now,
  );
  const commit = get('commits/' + head);
  if (
    pull.base.sha !== parent ||
    pull.base.repo.id !== repoId ||
    pull.head.repo?.id !== repoId ||
    pull.head.ref !== 'codex/autonomy-core-release' ||
    pull.user.id !== owner ||
    pull.merged_by?.id !== owner ||
    commit.sha !== head ||
    commit.parents?.length !== 1 ||
    commit.parents[0].sha !== parent ||
    commit.commit?.verification?.verified !== true ||
    commit.commit.tree.sha !== tree
  )
    throw Error('Wrong core-only release merge');
  return pull;
}

export function verifyCoreRecord(comment, hash, a, proof) {
  const { pull, ci, codeql, now } = proof;
  if (
    comment.user?.id !== owner ||
    comment.user.type !== 'User' ||
    comment.author_association !== 'OWNER' ||
    comment.issue_url?.toLowerCase() !==
      'https://api.github.com/repos/' + repo + '/issues/' + number ||
    !fresh(comment.created_at, now) ||
    comment.created_at !== comment.updated_at ||
    !(
      Date.parse(a.measuredAt) >=
        Math.max(
          Date.parse(pull.merged_at),
          Date.parse(ci.updated_at),
          Date.parse(codeql.updated_at),
        ) && Date.parse(comment.created_at) >= Date.parse(a.measuredAt)
    ) ||
    !/^[a-f0-9]{64}$/.test(hash) ||
    comment.body !== coreRecord(a.commit, hash)
  )
    throw Error('Unverified core publication record');
}

export function verifyCore(a, head, firefoxSha, recordId, hash, support, now = Date.now()) {
  if (!coreScope(a, support) || !Number.isSafeInteger(recordId) || recordId < 1)
    throw Error('Invalid core release scope or record');
  const pull = verifyCoreSource(head, api, now);
  const { ci, codeql } = verifyBuilds(a, head, firefoxSha, api, now);
  const record = api('issues/comments/' + recordId);
  if (record.id !== recordId) throw Error('Wrong publication record');
  verifyCoreRecord(record, hash, a, { pull, ci, codeql, now });
  return { pull, recordId };
}
