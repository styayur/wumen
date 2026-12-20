import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

// Hash the unpacked tree, including popup, background, manifest and translations.
// Sorting and forward slashes keep extracted Windows and Linux paths equivalent.
export function buildEvidence(dir) {
  const hash = createHash('sha256');
  function visit(folder, prefix) {
    const entries = readdirSync(folder, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    );
    for (const e of entries) {
      const name = prefix + e.name,
        file = path.join(folder, e.name);
      if (e.isDirectory()) visit(file, name + '/');
      else if (e.isFile()) {
        const bytes = readFileSync(file);
        hash.update(JSON.stringify([name, bytes.length]) + '\n').update(bytes);
      } else throw new Error('Unexpected extension entry');
    }
  }
  visit(dir, '');
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  return {
    version: manifest.version,
    displayVersion: manifest.version_name ?? manifest.version,
    buildSha256: hash.digest('hex'),
  };
}
export function scriptHash(dir) {
  return createHash('sha256')
    .update(readFileSync(path.join(dir, 'content-scripts/wumen.js')))
    .digest('hex');
}
