// All calls go to the fixed repository. User-supplied links only provide IDs.
import { api, repo, verifiedArtifact } from './github-artifact.mjs';
import { buildEvidence } from './build-evidence.mjs';
export const week = 7 * 86400000;
export function fresh(value, now = Date.now()) {
  const time = Date.parse(value);
  return (
    typeof value === 'string' &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value) &&
    time <= now &&
    time >= now - week &&
    new Date(time).toISOString().slice(0, 19) === value.slice(0, 19)
  );
}
const sha = (value) => /^[a-f0-9]{40}$/.test(value);
const digest = (value) => /^[a-f0-9]{64}$/.test(value);
const idOf = (url, kind) => {
  const match =
    typeof url === 'string' &&
    new RegExp('^https://github\\.com/' + repo + '/' + kind + '/([1-9][0-9]*)$', 'i').exec(url);
  if (!match || !Number.isSafeInteger(Number(match[1]))) throw Error('Invalid ' + kind + ' URL');
  return Number(match[1]);
};
const person = (r, author) =>
  r.user?.type === 'User' &&
  Number.isSafeInteger(r.user.id) &&
  r.user.id > 0 &&
  r.user.id !== author.id &&
  r.user.login &&
  r.user.login.toLowerCase() !== author.login.toLowerCase() &&
  ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(r.author_association);
const jobs = {
  ci: ['lint-and-typecheck', 'unit-and-integration', 'build', 'e2e', 'audit'],
  codeql: ['analyze'],
};
export const requiredSteps = {
  'lint-and-typecheck': ['Run pnpm lint', 'Run pnpm format:check', 'Run pnpm typecheck'],
  'unit-and-integration': ['Run pnpm test', 'Run node --test tests/*.test.mjs'],
  build: ['Run pnpm build', 'Verify production manifest scope', 'Run pnpm build:firefox'],
  e2e: ['Run pnpm test:e2e', 'Perturb local promotion fixtures and check native controls'],
  audit: ['Run pnpm audit --audit-level high'],
  analyze: ['Run github/codeql-action/init@', 'Run github/codeql-action/analyze@'],
};
export function verifyWorkflow(workflow, url, head, get = api, now = Date.now()) {
  const id = idOf(url, 'actions/runs');
  const prefix = 'actions/runs/' + id;
  const run = get(prefix);
  const file = workflow + '.yml';
  if (
    !jobs[workflow] ||
    !sha(head) ||
    run.id !== id ||
    run.repository?.full_name?.toLowerCase() !== repo ||
    run.head_sha !== head ||
    run.head_branch !== 'main' ||
    run.event !== 'push' ||
    run.path !== '.github/workflows/' + file ||
    run.status !== 'completed' ||
    run.conclusion !== 'success' ||
    !Number.isSafeInteger(run.run_attempt) ||
    run.run_attempt < 1 ||
    !fresh(run.run_started_at, now) ||
    !fresh(run.updated_at, now) ||
    Date.parse(run.updated_at) < Date.parse(run.run_started_at)
  )
    throw Error('Missing successful main push for ' + workflow);
  const latest = get(
    'actions/workflows/' + file + '/runs?event=push&branch=main&head_sha=' + head + '&per_page=1',
  ).workflow_runs?.[0];
  if (
    latest?.id !== id ||
    latest.run_attempt !== run.run_attempt ||
    latest.status !== 'completed' ||
    latest.conclusion !== 'success'
  )
    throw Error('Superseded workflow ' + workflow);
  const list = get(prefix + '/attempts/' + run.run_attempt + '/jobs?per_page=100');
  if (
    list.total_count !== list.jobs.length ||
    jobs[workflow].some((name) => {
      const matches = list.jobs.filter((j) => j.name === name);
      const [job] = matches;
      return (
        matches.length !== 1 ||
        job.run_id !== id ||
        job.run_attempt !== run.run_attempt ||
        job.head_sha !== head ||
        job.status !== 'completed' ||
        job.conclusion !== 'success' ||
        !job.steps?.length ||
        job.steps.some(
          (s) => s.status !== 'completed' || !['success', 'skipped'].includes(s.conclusion),
        ) ||
        requiredSteps[name].some(
          (step) =>
            !job.steps.some(
              (s) =>
                s.conclusion === 'success' &&
                (step.endsWith('@')
                  ? s.name.startsWith(step) && sha(s.name.slice(step.length))
                  : s.name === step),
            ),
        ) ||
        !(
          Date.parse(job.started_at) >= Date.parse(run.run_started_at) &&
          Date.parse(job.completed_at) >= Date.parse(job.started_at) &&
          Date.parse(job.completed_at) <= Date.parse(run.updated_at)
        )
      );
    })
  )
    throw Error('Missing or failed jobs for ' + workflow);
  return run;
}

export function verifyMerge(url, head, get = api, now = Date.now()) {
  const pr = idOf(url, 'pull');
  const pull = get('pulls/' + pr);
  if (
    !sha(head) ||
    pull.number !== pr ||
    pull.merged !== true ||
    pull.base?.ref !== 'main' ||
    pull.base.repo?.full_name?.toLowerCase() !== repo ||
    pull.merge_commit_sha !== head ||
    !Number.isSafeInteger(pull.user?.id) ||
    !pull.user.login ||
    !sha(pull.head?.sha) ||
    !fresh(pull.merged_at, now)
  )
    throw Error('Review must cover the merge at HEAD');
  const tree = get('commits/' + pull.head.sha).commit?.tree?.sha;
  if (!sha(tree) || tree !== get('commits/' + head).commit?.tree?.sha)
    throw Error('Unreviewed merge tree');
  return { pr, pull, tree };
}

// Owner authentication replaces only the second maintainer's decision.
// The post-build receipt, manual observations and all automated checks remain mandatory.
const ownerId = 324560549;
export const ownerReview = (a) =>
  a.reviewWaiver === 'owner-maintained' &&
  !('reviewId' in a) &&
  !('reviewer' in a) &&
  !('policy' in a) &&
  !('waivers' in a);

export function verifyReview(acceptance, head, get = api, now = Date.now()) {
  const { pr, pull, tree } = verifyMerge(acceptance.review, head, get, now);
  const decisions = new Map();
  for (let page = 1; ; page++) {
    if (page > 100) throw Error('Incomplete review history');
    const reviews = get('pulls/' + pr + '/reviews?per_page=100&page=' + page);
    for (const r of reviews) {
      if (!person(r, pull.user)) continue;
      if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state))
        decisions.set(r.user.id, r);
    }
    if (reviews.length < 100) break;
  }
  const latest = [...decisions.values()];
  if ('reviewWaiver' in acceptance) {
    const repository = get('');
    if (
      !ownerReview(acceptance) ||
      repository.id !== 1490898098 ||
      repository.owner?.id !== ownerId ||
      repository.owner.type !== 'User' ||
      repository.full_name?.toLowerCase() !== repo ||
      pull.base.repo.id !== repository.id ||
      latest.some((r) => r.state === 'CHANGES_REQUESTED')
    )
      throw Error('Invalid owner waiver or unresolved review');
    return { pr, pull, tree, reviewWaiver: acceptance.reviewWaiver };
  }
  const reviewer = latest.find(
    (r) =>
      r.state === 'APPROVED' &&
      r.commit_id === pull.head.sha &&
      fresh(r.submitted_at, now) &&
      Date.parse(r.submitted_at) <= Date.parse(pull.merged_at) &&
      r.id === acceptance.reviewId,
  );
  if (
    !Number.isSafeInteger(acceptance.reviewId) ||
    !reviewer ||
    latest.some((r) => r.state === 'CHANGES_REQUESTED')
  )
    throw Error('Missing current independent approval or unresolved review');
  return { pr, pull, reviewer, tree };
}

export function verifyBuilds(acceptance, head, firefoxSha256, get = api, now = Date.now()) {
  if (
    !sha(head) ||
    acceptance?.commit !== head ||
    !digest(firefoxSha256) ||
    acceptance.firefoxSha256 !== firefoxSha256 ||
    !digest(acceptance.buildSha256)
  )
    throw Error('Evidence does not cover HEAD and both builds');
  if (get('').default_branch !== 'main' || get('commits/main').sha !== head)
    throw Error('Stable release must use the current default branch commit');
  const ci = verifyWorkflow('ci', acceptance.ci, head, get, now);
  const codeql = verifyWorkflow('codeql', acceptance.codeql, head, get, now);
  for (const [name, hash] of [
    ['chrome-mv3', acceptance.buildSha256],
    ['firefox-mv3', firefoxSha256],
  ]) {
    const build = verifiedArtifact(ci, name, buildEvidence, get);
    if (
      build.buildSha256 !== hash ||
      build.version !== acceptance.version ||
      build.displayVersion !== acceptance.version
    )
      throw Error('Unmatched Linux build ' + name);
  }
  return { ci, codeql };
}

export function verifyMain(acceptance, head, firefoxSha256, get = api, now = Date.now()) {
  const source = verifyReview(acceptance, head, get, now);
  return { ...source, ...verifyBuilds(acceptance, head, firefoxSha256, get, now) };
}

// Authenticate a separate acknowledgement of the exact post-merge report bytes.
export function verifyReceipt(proof, commentId, hash, acceptance, get = api, now = Date.now()) {
  if (!Number.isSafeInteger(commentId) || commentId <= 0 || !digest(hash))
    throw Error('Missing acceptance receipt');
  const c = get('issues/comments/' + commentId);
  const owner = proof.reviewWaiver === 'owner-maintained' && ownerReview(acceptance);
  const authenticated = owner
    ? c.user?.type === 'User' &&
      c.user.id === ownerId &&
      c.user.login?.toLowerCase() === 'styayur' &&
      c.author_association === 'OWNER'
    : !('reviewWaiver' in proof) &&
      !('reviewWaiver' in acceptance) &&
      person(c, proof.pull.user) &&
      c.user.id === proof.reviewer.user.id;
  const prefix = owner ? 'Wumen owner acceptance ' : 'Wumen acceptance ';
  if (
    c.id !== commentId ||
    c.issue_url?.toLowerCase() !== 'https://api.github.com/repos/' + repo + '/issues/' + proof.pr ||
    !authenticated ||
    !fresh(c.created_at, now) ||
    c.updated_at !== c.created_at ||
    !(
      Date.parse(c.created_at) >=
      Math.max(
        Date.parse(acceptance.measuredAt),
        Date.parse(proof.ci.updated_at),
        Date.parse(proof.codeql.updated_at),
      )
    ) ||
    c.body !== prefix + acceptance.commit + ' sha256:' + hash
  )
    throw Error('Unverified acceptance receipt');
  return c.user.login;
}

export function assetNames(version) {
  if (!/^\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?$/.test(version)) throw Error('Invalid version');
  const modern = Number(version.split('.')[0]) > 0 || Number(version.split('.')[1]) >= 6;
  return [
    'SHA256SUMS',
    ...['chrome-mv3', ...(modern ? ['msedge-mv3', 'firefox-mv3'] : []), 'source'].map(
      (s) => 'wumen-' + version + '-' + s + '.zip',
    ),
  ];
}
export function verifyAssets(version, digests, get = api, head) {
  const expected = assetNames(version);
  if (
    !digests ||
    Object.keys(digests).length !== expected.length ||
    expected.some((n) => !digest(digests[n]))
  )
    throw Error('Incomplete asset set');
  const tag = 'v' + version,
    stable = !version.includes('-');
  const release = get('releases/tags/' + tag);
  if (
    !Number.isSafeInteger(release.id) ||
    release.draft !== false ||
    release.tag_name !== tag ||
    release.prerelease !== !stable ||
    release.assets?.length !== expected.length ||
    (stable &&
      (!sha(head) ||
        get('commits/' + tag).sha !== head ||
        get('releases/latest').id !== release.id))
  )
    throw Error('Wrong published release, tag or Latest status');
  for (const name of expected) {
    const assets = release.assets.filter((a) => a.name === name);
    if (
      assets.length !== 1 ||
      assets[0].state !== 'uploaded' ||
      !(assets[0].size > 0) ||
      assets[0].digest !== 'sha256:' + digests[name]
    )
      throw Error('Unverified GitHub digest for ' + name);
  }
  return release.id;
}
