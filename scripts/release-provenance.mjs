// Read-only checks before packaging a stable release. Use fixed repository and
// workflow paths. Never follow a supplied link or take a branch name from it.
import { execFileSync } from 'node:child_process';
const repo = 'styayur/wumen';
function github(endpoint) {
  return JSON.parse(
    execFileSync(
      'gh',
      ['api', '--hostname', 'github.com', 'repos/' + repo + (endpoint ? '/' + endpoint : '')],
      { encoding: 'utf8' },
    ),
  );
}

export function verifyMain(acceptance, head, firefoxSha256, get = github) {
  if (
    !/^[0-9a-f]{40}$/.test(head) ||
    acceptance?.commit !== head ||
    !/^[0-9a-f]{64}$/.test(firefoxSha256) ||
    acceptance.firefoxSha256 !== firefoxSha256
  )
    throw new Error('Evidence does not cover HEAD and the Firefox build');
  const repository = get('');
  if (repository.default_branch !== 'main' || get('commits/main').sha !== head)
    throw new Error('Stable release must use the current default branch commit');
  const pr = acceptance.review?.match(
    /^https:\/\/github\.com\/styayur\/wumen\/pull\/(\d+)(?:#[-\w]+)?$/i,
  )?.[1];
  if (!pr) throw new Error('A reviewed pull request is required');
  const pull = get('pulls/' + pr);
  if (
    pull.merged !== true ||
    pull.base?.ref !== 'main' ||
    pull.merge_commit_sha !== head ||
    !pull.user?.login ||
    !pull.head?.sha
  )
    throw new Error('Review must cover the merge at HEAD');
  const decisions = new Map();
  for (let page = 1; ; page++) {
    const reviews = get('pulls/' + pr + '/reviews?per_page=100&page=' + page);
    for (const r of reviews) {
      if (
        r.user?.type !== 'User' ||
        !r.user.login ||
        r.user.login === pull.user.login ||
        !['OWNER', 'MEMBER', 'COLLABORATOR'].includes(r.author_association)
      )
        continue;
      if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state))
        decisions.set(r.user.login, r);
    }
    if (reviews.length < 100) break;
  }
  const latest = [...decisions.values()];
  if (
    !latest.some((r) => r.state === 'APPROVED' && r.commit_id === pull.head.sha) ||
    latest.some((r) => r.state === 'CHANGES_REQUESTED')
  )
    throw new Error('Missing current independent approval or unresolved review');
  for (const workflow of ['ci', 'codeql']) {
    const id = acceptance[workflow]?.match(
      /^https:\/\/github\.com\/styayur\/wumen\/actions\/runs\/(\d+)(?:#[-\w]+)?$/i,
    )?.[1];
    if (!id) throw new Error('Missing run for ' + workflow);
    const run = get('actions/runs/' + id);
    if (
      run.head_sha !== head ||
      run.head_branch !== 'main' ||
      run.event !== 'push' ||
      run.path !== '.github/workflows/' + workflow + '.yml' ||
      run.status !== 'completed' ||
      run.conclusion !== 'success'
    )
      throw new Error('Missing successful main push for ' + workflow);
  }
}

export function verifyAssets(version, digests, get = github) {
  if (!/^\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?$/.test(version)) throw new Error('Invalid version');
  const tag = 'v' + version;
  const stable = !version.includes('-');
  const release = get('releases/tags/' + tag);
  if (
    release.draft ||
    release.tag_name !== tag ||
    release.prerelease !== !stable ||
    (stable && get('releases/latest').id !== release.id)
  )
    throw new Error('Wrong published release or Latest status');
  for (const [name, digest] of Object.entries(digests)) {
    const assets = release.assets.filter((a) => a.name === name);
    if (
      assets.length !== 1 ||
      assets[0].state !== 'uploaded' ||
      !/^[0-9a-f]{64}$/.test(digest) ||
      assets[0].digest !== 'sha256:' + digest
    )
      throw new Error('Unverified GitHub digest for ' + name);
  }
  return release.id;
}
