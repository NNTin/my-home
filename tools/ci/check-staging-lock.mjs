import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CI = '.github/workflows/main.yml';
export const NIGHTLY = '.github/workflows/nightly.yml';
export const NIGHTLY_STAGING = './.github/workflows/nightly-staging.yml';

const indentOf = (line) => line.length - line.trimStart().length;
const isContent = (line) => line.trim() !== '' && !line.trimStart().startsWith('#');

export function jobBlocks(text) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => /^jobs:\s*$/.test(line));
  if (start < 0) return [];
  const found = [];
  let current;
  for (const line of lines.slice(start + 1)) {
    if (!isContent(line)) continue;
    if (indentOf(line) === 0) break;
    const name = /^ {2}([\w-]+):\s*$/.exec(line);
    if (name) {
      current = { name: name[1], lines: [] };
      found.push(current);
    } else current?.lines.push(line);
  }
  return found;
}

export function concurrencyOf(block) {
  const at = block.lines.findIndex((line) => /^ {4}concurrency:\s*$/.test(line));
  if (at < 0) return undefined;
  const keys = {};
  for (const line of block.lines.slice(at + 1)) {
    if (indentOf(line) <= 4) break;
    const pair = /^\s+([\w-]+):\s*(.*?)\s*$/.exec(line);
    if (pair) keys[pair[1]] = pair[2].replace(/^'(.*)'$/, '$1');
  }
  return keys;
}

const groupFor = (group, environment) =>
  group === '${{ matrix.environment }}' ? environment : group;

export function findings({ ci, nightly }) {
  const found = [];
  const deploy = jobBlocks(ci).find(({ name }) => name === 'deploy');
  const deployLock = deploy && concurrencyOf(deploy);
  const night = jobBlocks(nightly).find(({ lines }) =>
    lines.some((line) => line.trim() === `uses: ${NIGHTLY_STAGING}`),
  );
  const nightLock = night && concurrencyOf(night);
  if (!deployLock?.group) found.push(`${CI}: the job deploy has no concurrency group`);
  if (!night) found.push(`${NIGHTLY}: no job calls ${NIGHTLY_STAGING}`);
  else if (!nightLock?.group)
    found.push(`${NIGHTLY}: the job ${night.name} has no concurrency group`);
  if (found.length) return found;
  const staging = groupFor(deployLock.group, 'staging');
  if (staging !== nightLock.group)
    found.push(
      `the deploy to staging takes the group '${staging}' and the nightly's checks on staging '${nightLock.group}': a deploy can replace staging while the night checks it`,
    );
  for (const [file, name, lock] of [
    [CI, 'deploy', deployLock],
    [NIGHTLY, night.name, nightLock],
  ])
    if (lock.queue !== 'max')
      found.push(
        `${file}: the job ${name} does not queue (queue: max): a run waiting for staging would cancel the one waiting before it`,
      );
  return found;
}

export const main = ({
  error = console.error,
  log = console.log,
  repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'),
  read = (file) => readFileSync(path.join(repo, file), 'utf8'),
} = {}) => {
  const found = findings({ ci: read(CI), nightly: read(NIGHTLY) });
  for (const line of found) error(line);
  if (found.length) return 1;
  log('staging lock: a deploy to staging and the nightly checks on staging wait for each other.');
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
