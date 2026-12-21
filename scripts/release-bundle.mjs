// Stage unsigned builds locally. Never tag, upload or overwrite an existing set.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildEvidence } from './build-evidence.mjs';
import { assetNames } from './release-provenance.mjs';
import { sha256 } from './github-artifact.mjs';
import { readiness } from './release-readiness.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
if (!/^\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?$/.test(version)) throw new Error('Invalid version');
if (git('status', '--porcelain')) throw new Error('Source archive requires a clean checkout');
const base = path.resolve('.cache', 'release-' + version);
const prepare = process.argv.includes('--prepare-evidence');
const out = path.join(base, prepare ? 'quarantine' : 'local-candidate');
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
if (!version.includes('-') && !prepare) {
  const gate = readiness(undefined, chrome, firefox);
  if (gate.releaseGate !== 'PASS') throw new Error('Release gate is blocked');
  // Only promote already measured bytes. Repacking changes ZIP metadata.
  mkdirSync(out);
  for (const name of assetNames(version)) {
    const bytes = readFileSync(path.join(base, 'quarantine', name));
    if (sha256(bytes) !== gate.proof.assets[name]) throw Error('Changed archive ' + name);
    writeFileSync(path.join(out, name), bytes, { flag: 'wx' });
  }
  console.info(out);
  process.exit(0);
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
      'pwsh',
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
  path.join(base, prepare ? 'quarantine.json' : 'build.json'),
  JSON.stringify(
    {
      commit: git('rev-parse', 'HEAD'),
      version,
      chrome: a,
      msedge: a,
      firefox: b,
      sums,
      ...(prepare ? { releaseGate: 'BLOCKED', purpose: 'verification-only' } : {}),
    },
    null,
    2,
  ) + '\n',
);
console.info(out);
