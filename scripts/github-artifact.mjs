// Only consume bytes served for a specific run of this repository. Check the
// GitHub archive digest before opening any file. Never execute artifact code.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const repo = 'styayur/wumen';
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
export function api(endpoint, binary = false) {
  const data = execFileSync(
    'gh',
    ['api', '--hostname', 'github.com', 'repos/' + repo + (endpoint ? '/' + endpoint : '')],
    { maxBuffer: 32 * 1024 * 1024, timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  return binary ? data : JSON.parse(data);
}

// Python's standard ZIP reader checks CRCs. Bound memory, reject ambiguous
// names, links and paths that could escape a disposable directory.
const unpack = String.raw`
import io, os, pathlib, stat, sys, zipfile
root=pathlib.Path(sys.argv[1])
seen=set()
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
    if not 0 < len(z.infolist()) <= 512 or sum(i.file_size for i in z.infolist()) > 64*1024*1024:
        raise ValueError('Unexpected artifact size')
    for info in z.infolist():
        name=info.filename.rstrip('/')
        if info.is_dir():
            continue
        parts=name.split('/')
        if (info.orig_filename!=name or any(p in ('', '.', '..') or p.endswith(('.', ' ')) or not all(c.isascii() and (c.isalnum() or c in '-_.') for c in p) for p in parts)
            or stat.S_ISLNK(info.external_attr>>16) or name.lower() in seen):
            raise ValueError('Unsafe archive member')
        seen.add(name.lower())
        dest=root.joinpath(*parts)
        if not dest.resolve().is_relative_to(root.resolve()):
            raise ValueError('Invalid member path')
        dest.parent.mkdir(parents=True,exist_ok=True)
        with dest.open('xb') as out:
            out.write(z.read(info))
`;
export function withArchive(bytes, inspect) {
  const dir = mkdtempSync(path.join(tmpdir(), 'wumen-artifact-'));
  try {
    execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-I', '-c', unpack, dir], {
      input: bytes,
      timeout: 30000,
    });
    return inspect(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
export function verifiedArtifact(run, name, inspect, get = api) {
  if (!Number.isSafeInteger(run.id) || run.id <= 0 || !/^[a-f\d]{40}$/.test(run.head_sha))
    throw Error('Invalid artifact run');
  const { artifacts, total_count } = get('actions/runs/' + run.id + '/artifacts?per_page=100');
  const matches = artifacts.filter((a) => a.name === name);
  const [a] = matches;
  if (
    artifacts.length !== total_count ||
    matches.length !== 1 ||
    !Number.isSafeInteger(a.id) ||
    a.id <= 0 ||
    a.expired !== false ||
    a.workflow_run?.id !== run.id ||
    a.workflow_run.head_sha !== run.head_sha ||
    !(a.size_in_bytes > 0 && a.size_in_bytes <= 32 * 1024 * 1024) ||
    !(
      Date.parse(a.created_at) >= Date.parse(run.run_started_at) &&
      Date.parse(a.created_at) <= Date.parse(run.updated_at)
    ) ||
    !/^sha256:[0-9a-f]{64}$/.test(a.digest)
  )
    throw Error('Missing or mismatched artifact ' + name);
  const bytes = get('actions/artifacts/' + a.id + '/zip', true);
  if (bytes.length !== a.size_in_bytes || 'sha256:' + sha256(bytes) !== a.digest)
    throw Error('Artifact digest mismatch');
  return withArchive(bytes, (dir) => inspect(dir, a.digest));
}
