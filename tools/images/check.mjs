import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const IMAGE = /\.(jpe?g|png|webp|gif|avif|tiff?|bmp|heic|heif|dng)$/i;
export const CAMERA_ONLY = /\.(heic|heif|dng|tiff?)$/i;
export const FOLDERS = [
  'apps/web/public/icons/',
  'apps/web/src/finishes/artworks/',
  'apps/web/src/finishes/textures/',
  'docs/design/',
  'packages/sakuga-vfx/',
];

const STORE =
  'photos live in the photo store, named by id (docs/photos.md); never commit one. A render of the model goes in docs/design/';

const jpegExif = (bytes) => {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1];
    if (marker === 0xda || marker === 0xd9) return false;
    const length = bytes.readUInt16BE(at + 2);
    if (marker === 0xe1 && bytes.toString('latin1', at + 4, at + 10) === 'Exif\0\0') return true;
    at += 2 + length;
  }
  return false;
};

const pngExif = (bytes) => {
  if (bytes.toString('latin1', 1, 4) !== 'PNG') return false;
  let at = 8;
  while (at + 8 <= bytes.length) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    if (type === 'eXIf') return true;
    if (type === 'IEND') return false;
    at += 12 + length;
  }
  return false;
};

const webpExif = (bytes) => {
  if (bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP')
    return false;
  let at = 12;
  while (at + 8 <= bytes.length) {
    if (bytes.toString('latin1', at, at + 4) === 'EXIF') return true;
    const length = bytes.readUInt32LE(at + 4);
    at += 8 + length + (length % 2);
  }
  return false;
};

export const hasExif = (bytes) => jpegExif(bytes) || pngExif(bytes) || webpExif(bytes);

export const problem = (file, bytes) => {
  if (CAMERA_ONLY.test(file)) return `${file}: a camera's format: ${STORE}.`;
  const coat = /^apps\/web\/src\/models\/assets\/[a-z0-9-]+-coat\.webp$/.test(file);
  if (!coat && !FOLDERS.some((folder) => file.startsWith(folder)))
    return `${file}: an image outside ${FOLDERS.join(', ')}: ${STORE}.`;
  if (hasExif(bytes)) return `${file}: carries camera metadata (EXIF), so it is a photo: ${STORE}.`;
  return undefined;
};

export const main = ({ error = console.error, log = console.log } = {}) => {
  const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: repo, encoding: 'utf8' })
    .split('\0')
    .filter((file) => IMAGE.test(file) && existsSync(path.join(repo, file)));
  const found = files
    .map((file) => problem(file, readFileSync(path.join(repo, file))))
    .filter((found) => found !== undefined);
  for (const line of found) error(line);
  if (found.length > 0) return 1;
  log(`images: ${files.length} files, none a photo.`);
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
