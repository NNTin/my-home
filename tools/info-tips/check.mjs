import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const POSES_FILE = fileURLToPath(
  new URL('../../apps/web/info-tips/poses.json', import.meta.url),
);
export const SIDES = ['off', 'on'];

export const imageName = (control, side) => `${control}.${side}.webp`;

export function readPoses(file = POSES_FILE) {
  const poses = JSON.parse(readFileSync(file, 'utf8'));
  const sized = (box) => Number.isInteger(box?.width) && Number.isInteger(box?.height);
  if (!sized(poses.viewport) || !sized(poses.image) || !Array.isArray(poses.poses))
    throw new Error(`${file}: needs viewport, image and poses (docs/views.md § Info-tip images)`);
  for (const pose of poses.poses)
    if (typeof pose.control !== 'string' || SIDES.some((side) => !pose[side]?.label))
      throw new Error(`${file}: a pose needs a control and a label for off and on`);
  return poses;
}

export function webpSize(bytes) {
  if (bytes.length < 30) return undefined;
  if (bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP')
    return undefined;
  const chunk = bytes.toString('latin1', 12, 16);
  if (chunk === 'VP8X')
    return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
  if (chunk === 'VP8 ')
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L') {
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  return undefined;
}

export function checkImages(dir, poses = readPoses()) {
  if (!existsSync(dir)) return [`${dir}: no info-tip images (docs/views.md § Info-tip images)`];
  const problems = [];
  const wanted = new Set();
  const { width, height } = poses.image;
  for (const { control } of poses.poses) {
    const read = [];
    for (const side of SIDES) {
      const name = imageName(control, side);
      wanted.add(name);
      const file = path.join(dir, name);
      if (!existsSync(file)) {
        problems.push(`${name}: missing`);
        continue;
      }
      const bytes = readFileSync(file);
      const size = webpSize(bytes);
      if (!size) problems.push(`${name}: not a WebP image`);
      else if (size.width !== width || size.height !== height)
        problems.push(`${name}: ${size.width}×${size.height}, not ${width}×${height}`);
      read.push(bytes);
    }
    const [off, on] = read;
    if (off && on && off.equals(on))
      problems.push(`${control}: off and on are the same picture; pick a pose that shows it`);
  }
  for (const name of readdirSync(dir))
    if (!wanted.has(name)) problems.push(`${name}: no pose in apps/web/info-tips/poses.json`);
  return problems;
}

export function main(argv, log = console) {
  const [dir] = argv;
  if (!dir || argv.length !== 1) {
    log.error('usage: node tools/info-tips/check.mjs <folder of the images>');
    return 2;
  }
  const problems = checkImages(dir);
  for (const problem of problems) log.error(`info-tips: ${problem}`);
  if (problems.length) return 1;
  log.log(`info-tips: ${readPoses().poses.length * 2} images in ${dir}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exit(main(process.argv.slice(2)));
