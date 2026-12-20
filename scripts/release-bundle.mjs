// Stage unsigned builds locally. Never tag, upload or overwrite an existing set.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildEvidence } from './build-evidence.mjs';
import { verifyMain } from './release-provenance.mjs';
import { readiness } from './release-readiness.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
if (!/^\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?$/.test(version)) throw new Error('Invalid version');
if (git('status', '--porcelain')) throw new Error('Source archive requires a clean checkout');
const base = path.resolve('.cache', 'release-' + version);
const out = path.join(base, 'local-candidate');
const chrome = path.resolve('.output/chrome-mv3'),
  firefox = path.resolve('.output/firefox-mv3');
const a = buildEvidence(chrome),
  b = buildEvidence(firefox);
if (
  a.displayVersion !== version ||
  a.version !== b.version ||
  (!version.includes('-') && a.version !== version)
)
  throw new Error('Manifest version mismatch');
for (const opts of [[], ['--firefox']])
  execFileSync(process.execPath, ['scripts/audit-manifest.mjs', ...opts], {
    stdio: 'inherit',
    env: { ...process.env, WUMEN_AUDIT_DIR: '' },
  });
if (!version.includes('-')) {
  const root = process.env.HEALTH_OUT || '.cache/health';
  if (readiness(root, chrome).releaseGate !== 'PASS') throw new Error('Release gate is blocked');
  verifyMain(
    JSON.parse(readFileSync(path.join(root, 'acceptance.json'), 'utf8')),
    git('rev-parse', 'HEAD'),
    b.buildSha256,
  );
}
mkdirSync(base, { recursive: true });
mkdirSync(out);
const files = [];
function target(suffix) {
  const name = 'wumen-' + version + '-' + suffix + '.zip';
  files.push(name);
  return path.join(out, name);
}
function pack(source, dest) {
  if (process.platform === 'win32') {
    execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory($env:WUMEN_INPUT,$env:WUMEN_OUTPUT)",
      ],
      { env: { ...process.env, WUMEN_INPUT: source, WUMEN_OUTPUT: dest } },
    );
  } else execFileSync('zip', ['-X', '-q', '-r', dest, '.'], { cwd: source });
}
const archive = target('chrome-mv3');
pack(chrome, archive);
copyFileSync(archive, target('msedge-mv3'));
pack(firefox, target('firefox-mv3'));
git('archive', '--format=zip', '--output=' + target('source'), 'HEAD');
const sums = files.map(
  (file) =>
    createHash('sha256')
      .update(readFileSync(path.join(out, file)))
      .digest('hex') +
    '  ' +
    file,
);
writeFileSync(path.join(out, 'SHA256SUMS'), sums.join('\n') + '\n');
writeFileSync(
  path.join(base, 'build.json'),
  JSON.stringify(
    { commit: git('rev-parse', 'HEAD'), version, chrome: a, msedge: a, firefox: b, sums },
    null,
    2,
  ) + '\n',
);
console.info(out);
