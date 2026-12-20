import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'src', 'assets', 'icon.svg');
const outputDir = path.join(root, 'public', 'icon');
const sizes = [16, 32, 48, 128];

await mkdir(outputDir, { recursive: true });

for (const size of sizes) {
  await sharp(source, { density: 384 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toFile(path.join(outputDir, `${size}.png`));
  console.info(`generated public/icon/${size}.png`);
}

await copyFile(source, path.join(outputDir, 'wumen.svg'));
console.info('generated public/icon/wumen.svg');
