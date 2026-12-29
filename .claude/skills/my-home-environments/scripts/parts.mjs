import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function stopwatch() {
  let last = performance.now();
  return (name) => {
    const now = performance.now();
    console.log(`time  ${name} ${((now - last) / 1000).toFixed(1)} s`);
    last = now;
  };
}

export function median(values) {
  const known = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!known.length) return null;
  const middle = Math.floor(known.length / 2);
  return known.length % 2 ? known[middle] : (known[middle - 1] + known[middle]) / 2;
}

export function timed(name, values) {
  const middle = median(values);
  const samples = values.map((value) => (Number.isFinite(value) ? Math.round(value) : 'never'));
  console.log(
    `timed  ${name}\t${middle === null ? 'never' : `${Math.round(middle)} ms`}\t${samples.join(' ')}`,
  );
}

export function piecesWanted(list) {
  if (list === undefined) return () => true;
  const patterns = list.split(',').filter(Boolean);
  return (id) =>
    patterns.some(
      (pattern) =>
        pattern === '*' ||
        pattern === id ||
        (pattern.endsWith('.*') && id.startsWith(pattern.slice(0, -1))),
    );
}

export async function catalogueParts(screens, list) {
  const pieces = process.env.CATALOG_PIECES;
  if (!process.env.SMOKE_SHARD && pieces === undefined) return { known: [], parts: null };
  const known = await list();
  const listed = known.filter(piecesWanted(pieces));
  if (pieces !== undefined)
    console.log(`pieces  ${listed.join(', ') || 'none'} of ${known.length}`);
  const parts = screens.flatMap(({ label }) => [
    `${label}/catalogue`,
    ...listed.map((id) => `${label}/piece/${id}`),
  ]);
  return { known, parts: selectParts('catalog', parts) };
}

export function parseShard(text) {
  if (!text) return null;
  const match = /^(\d+)\/(\d+)$/.exec(text);
  const index = Number(match?.[1]);
  const count = Number(match?.[2]);
  if (!match || count < 1 || index < 1 || index > count)
    throw new Error(`a shard is i/n with 1 ≤ i ≤ n, not '${text}'`);
  return { index, count };
}

export function shardOf(parts, { index, count }, weight = () => 1) {
  const longestFirst = [...new Set(parts)].sort(
    (a, b) => weight(b) - weight(a) || (a < b ? -1 : a > b ? 1 : 0),
  );
  const load = new Array(count).fill(0);
  const owner = new Map();
  for (const part of longestFirst) {
    let lightest = 0;
    for (let shard = 1; shard < count; shard++) if (load[shard] < load[lightest]) lightest = shard;
    load[lightest] += weight(part);
    owner.set(part, lightest + 1);
  }
  return parts.filter((part) => owner.get(part) === index);
}

export function weights(
  check,
  file = fileURLToPath(new URL('shard-weights.json', import.meta.url)),
) {
  const table = JSON.parse(readFileSync(file, 'utf8'))[check] ?? {};
  const known = Object.values(table).sort((a, b) => a - b);
  const median = known.length ? known[Math.floor(known.length / 2)] : 1;
  return (part) => table[part] ?? median;
}

export function selectParts(check, parts, shard = process.env.SMOKE_SHARD) {
  const which = parseShard(shard);
  if (!which) return new Set(parts);
  const mine = shardOf(parts, which, weights(check));
  console.log(
    `shard  ${check} ${which.index}/${which.count}: ${mine.length} of ${parts.length} parts: ${mine.join(', ')}`,
  );
  return new Set(mine);
}

export function recordCheck(name, ok, word = ok ? 'ok' : 'FAIL') {
  if (process.env.CHECK_NAMES) appendFileSync(process.env.CHECK_NAMES, `${word}\t${name}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === 'shard') {
  const [, , , check, shard, ...parts] = process.argv;
  try {
    for (const part of shardOf(parts, parseShard(shard), weights(check))) console.log(part);
  } catch (error) {
    console.error(`parts.mjs: ${error.message}`);
    process.exit(1);
  }
}
