import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  assetManifest,
  finishCuts,
  LUMINANCE_WEIGHTS,
  measuredRoughness,
  textureFiles,
  tileLayout,
  tilesProblem,
} from '../../packages/shared/src/finishes/index.ts';
import { finishListing } from '../../packages/shared/src/finishes/listing.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const texturesDir = join(root, 'apps/web/src/finishes/textures');
const manifestPath = join(root, 'apps/web/src/finishes/ASSETS.md');
const pinsPath = join(dirname(fileURLToPath(import.meta.url)), 'checksums.json');
const cache = join(tmpdir(), 'my-home-finishes');
const USER_AGENT = 'my-home-finish-fetch';

const SOURCE = '2k';

const QUALITY = {
  color: { 512: 80, 1024: 74 },
  normal: { 512: 84, 1024: 80 },
  roughness: { 512: 60, 1024: 60 },
};

const hash = (algorithm, data) => createHash(algorithm).update(data).digest('hex');

async function download(url, name) {
  const target = join(cache, name);
  if (existsSync(target)) return readFileSync(target);
  const response = await fetch(url, { headers: { 'user-agent': USER_AGENT } });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, data);
  return data;
}

async function json(url) {
  const response = await fetch(url, { headers: { 'user-agent': USER_AGENT } });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

const pins = existsSync(pinsPath) ? JSON.parse(readFileSync(pinsPath, 'utf8')) : {};
function checkPin(name, data) {
  const sha256 = hash('sha256', data);
  if (pins[name] === undefined) pins[name] = sha256;
  else if (pins[name] !== sha256)
    throw new Error(`${name}: SHA-256 ${sha256} differs from the pinned ${pins[name]}`);
}

async function polyHavenSources(assetId, maps) {
  const files = await json(`https://api.polyhaven.com/files/${assetId}`);
  const key = { color: 'Diffuse', normal: 'nor_gl', roughness: 'Rough' };
  const out = {};
  for (const map of maps) {
    const file = files[key[map]]?.[SOURCE]?.jpg;
    if (!file) throw new Error(`${assetId}: no ${SOURCE} ${map} map`);
    const name = `polyhaven/${assetId}/${map}.jpg`;
    const data = await download(file.url, name);
    if (hash('md5', data) !== file.md5)
      throw new Error(`${assetId} ${map}: MD5 differs from Poly Haven's ${file.md5}`);
    out[map] = join(cache, name);
  }
  return out;
}

async function ambientCgSources(assetId, maps) {
  const attribute = `${SOURCE.toUpperCase()}-JPG`;
  const found = await json(
    `https://ambientcg.com/api/v2/full_json?id=${assetId}&include=downloadData`,
  );
  const downloads =
    found.foundAssets?.[0]?.downloadFolders?.default?.downloadFiletypeCategories?.zip?.downloads;
  const entry = downloads?.find((d) => d.attribute === attribute);
  if (!entry) throw new Error(`${assetId}: no ${attribute} archive`);
  const name = `ambientcg/${entry.fileName}`;
  const data = await download(entry.downloadLink, name);
  if (data.length !== entry.size)
    throw new Error(`${assetId}: ${data.length} bytes, ambientCG says ${entry.size}`);
  checkPin(entry.fileName, data);
  const folder = join(cache, 'ambientcg', assetId);
  mkdirSync(folder, { recursive: true });
  execFileSync('unzip', ['-o', '-q', join(cache, name), '-d', folder]);
  const key = { color: 'Color', normal: 'NormalGL', roughness: 'Roughness' };
  return Object.fromEntries(
    maps.map((map) => [map, join(folder, `${assetId}_${attribute}_${key[map]}.jpg`)]),
  );
}

function convert(source, target, map, size, { crop, tone, phoneColorQuality }) {
  mkdirSync(dirname(target), { recursive: true });
  const percent = crop === undefined ? [] : [`${crop * 100}%x${crop * 100}%+0+0`];
  execFileSync('convert', [
    source,
    ...(percent.length ? ['-gravity', 'NorthWest', '-crop', percent[0], '+repage'] : []),
    ...(map === 'roughness' ? ['-colorspace', 'Gray'] : []),
    ...(map === 'color' && tone
      ? ['-modulate', `${tone.brightness * 100},${tone.saturation * 100}`]
      : []),
    '-filter',
    'Lanczos',
    '-resize',
    `${size}x${size}!`,
    '-strip',
    '-quality',
    String(
      map === 'color' && size === 512
        ? (phoneColorQuality ?? QUALITY[map][size])
        : QUALITY[map][size],
    ),
    '-define',
    'webp:method=6',
    target,
  ]);
}

const BETWEEN_TILES = { normal: '#8080ff', roughness: '#e6e6e6' };

function turnedQuarterWithItsNormals(source, map) {
  if (map !== 'normal') return ['(', source, '-rotate', '90', ')'];
  const channel = (name, ...rest) => [
    '(',
    '-clone',
    '0',
    '-channel',
    name,
    '-separate',
    '+channel',
    ...rest,
    ')',
  ];
  return [
    '(',
    source,
    '-rotate',
    '90',
    ...channel('G'),
    ...channel('R', '-negate'),
    ...channel('B'),
    '-delete',
    '0',
    '-combine',
    ')',
  ];
}

function cutTiles(finish, source, map) {
  const { tiles } = finishCuts[finish.id];
  const problem = tilesProblem(tiles, finish);
  if (problem) throw new Error(`${finish.id}: ${problem}`);
  const size = Number(execFileSync('identify', ['-format', '%w', source]));
  const perMetre = size / tiles.sourceMetres;
  const px = (metres) => Math.round(metres * perMetre);
  const layout = tileLayout(tiles, finish.id);
  const [width, height] = [px(layout.width), px(layout.height)];
  const [long, short] = [px(tiles.length), px(tiles.width)];
  const place = layout.tiles.flatMap(({ x, y, from }) => {
    const cut = [
      'mpr:source',
      '-crop',
      `${long}x${short}+${px(from[1])}+${px(from[0])}`,
      '+repage',
    ];
    return [px(x), px(x) - width]
      .filter((left) => left < width && left + long > 0)
      .flatMap((left) => [
        '(',
        ...cut,
        ')',
        '-geometry',
        `+${left}+${px(y)}`.replace('+-', '-'),
        '-composite',
      ]);
  });
  const target = join(cache, 'tiles', finish.texture.id, `${map}.png`);
  mkdirSync(dirname(target), { recursive: true });
  execFileSync('convert', [
    ...turnedQuarterWithItsNormals(source, map),
    '-write',
    'mpr:source',
    '+delete',
    '-size',
    `${width}x${height}`,
    `xc:${map === 'color' ? tiles.jointColor : BETWEEN_TILES[map]}`,
    ...place,
    target,
  ]);
  return target;
}

async function fetchFinish(finish) {
  const { texture, source } = finish;
  const downloaded =
    source.provider === 'Poly Haven'
      ? await polyHavenSources(source.assetId, texture.maps)
      : await ambientCgSources(source.assetId, texture.maps);
  const cut = finishCuts[finish.id] ?? {};
  const sources = cut.tiles
    ? Object.fromEntries(texture.maps.map((map) => [map, cutTiles(finish, downloaded[map], map)]))
    : downloaded;
  for (const file of textureFiles(finish)) {
    convert(sources[file.map], join(texturesDir, file.path), file.map, file.size, {
      ...source,
      ...cut,
    });
  }
  console.log(`fetched ${finish.id} (${source.provider} ${source.assetId})`);
}

const MEASURED_WITHIN = 0.002;
const LINEAR = Array.from({ length: 256 }, (_, value) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

async function measureRoughness(set) {
  const pixels = (map) =>
    sharp(join(texturesDir, set, `${map}-1024.webp`))
      .removeAlpha()
      .raw()
      .toBuffer();
  const [color, roughness] = await Promise.all([pixels('color'), pixels('roughness')]);
  let n = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let p = 0; p < roughness.length; p += 3) {
    const x = LUMINANCE_WEIGHTS.reduce((sum, weight, k) => sum + weight * LINEAR[color[p + k]], 0);
    const y = roughness[p + 1] / 255;
    n += 1;
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
  }
  const perLuminance = (sxy / n - (sx / n) * (sy / n)) / (sxx / n - (sx / n) ** 2);
  return { mean: sy / n, base: sy / n - perLuminance * (sx / n), perLuminance };
}

const third = (value) => Number(value.toFixed(3));

async function checkRoughness() {
  const sets = finishListing
    .filter((f) => f.texture && !f.texture.sharedWith && f.texture.maps.includes('roughness'))
    .map((f) => f.texture.id);
  const extra = Object.keys(measuredRoughness).filter((set) => !sets.includes(set));
  for (const set of extra) console.log(`${set}: has no roughness map, and a measured roughness`);
  let differs = extra.length;
  for (const set of sets) {
    const measured = await measureRoughness(set);
    const stored = measuredRoughness[set];
    const off =
      !stored ||
      Object.entries(measured).some(
        ([key, value]) => Math.abs(value - stored[key]) > MEASURED_WITHIN,
      );
    const line = `'${set}': { mean: ${third(measured.mean)}, base: ${third(measured.base)}, perLuminance: ${third(measured.perLuminance)} },`;
    console.log(off ? `${line} differs from definitions/roughness.ts` : line);
    if (off) differs += 1;
  }
  if (differs > 0) process.exitCode = 1;
}

function writeManifest() {
  const facts = new Map();
  for (const file of finishListing.flatMap(textureFiles)) {
    const path = join(texturesDir, file.path);
    if (!existsSync(path)) continue;
    const data = readFileSync(path);
    facts.set(file.path, { bytes: data.length, sha256: hash('sha256', data) });
  }
  writeFileSync(manifestPath, assetManifest(finishListing, facts));
  execFileSync('pnpm', ['exec', 'prettier', '--write', manifestPath], { cwd: root });
  console.log(`wrote ${manifestPath}`);
}

const USAGE = `The texture files of the finish library (docs/design/realistic-render.md §5.3).

  pnpm finishes:fetch [finish id ...]   download, verify, convert, then write the manifest
  pnpm finishes:manifest                write apps/web/src/finishes/ASSETS.md from the files
  pnpm finishes:roughness               measure each roughness map: its mean and its fit on the
                                        colour map's linear luminance, against definitions/roughness.ts

Runs on a developer machine or in an agent session, never in CI: CI only checks the result
(apps/web/src/finishes/assets.test.ts). Needs ImageMagick (\`convert\`, with WebP) and \`unzip\`.
Sources are CC0 libraries only. A texture made from one of the owner's photos is never a file here:
it stays in the image store (docs/home-model.md, A texture from the image store).`;

const [command, ...ids] = process.argv.slice(2);
if (command === '--help') {
  console.log(USAGE);
} else if (command === 'fetch') {
  const textured = finishListing.filter((f) => f.texture);
  const unknown = ids.filter((id) => !textured.some((f) => f.id === id));
  if (unknown.length) throw new Error(`Not a textured finish: ${unknown.join(', ')}`);
  for (const finish of textured.filter((f) => ids.length === 0 || ids.includes(f.id))) {
    await fetchFinish(finish);
  }
  writeFileSync(pinsPath, `${JSON.stringify(pins, null, 2)}\n`);
  writeManifest();
} else if (command === 'manifest') {
  writeManifest();
} else if (command === 'roughness') {
  await checkRoughness();
} else {
  console.error('usage: fetch.mjs fetch [finish id ...] | manifest | roughness');
  process.exit(2);
}
