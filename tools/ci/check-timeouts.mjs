import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FOLDER = '.github/workflows';
export const MOST_MINUTES = 30;
export const MATRIX_TIMEOUT = '${{ matrix.timeout }}';
export const LONGER = {
  '.github/workflows/environment-checks.yml#preview': {
    minutes: 60,
    why: "the preview of develop lives as long as its job, and its checks queue for the account's runners: a queue of 25 minutes, the slowest shard's 14 and the set-up",
  },
};

const indentOf = (line) => line.length - line.trimStart().length;
const isContent = (line) => line.trim() !== '' && !line.trimStart().startsWith('#');

export const jobs = (text) => {
  const found = [];
  let inJobs = false;
  let jobIndent = -1;
  let job;
  text.split('\n').forEach((line, index) => {
    if (!isContent(line)) return;
    const indent = indentOf(line);
    if (indent === 0) {
      inJobs = /^jobs:\s*(#.*)?$/.test(line);
      jobIndent = -1;
      job = undefined;
      return;
    }
    if (!inJobs) return;
    if (jobIndent === -1) jobIndent = indent;
    if (indent === jobIndent) {
      const name = /^\s*(?:"([^"]+)"|'([^']+)'|([\w-]+))\s*:/.exec(line);
      job = { name: name?.[1] ?? name?.[2] ?? name?.[3] ?? line.trim(), line: index + 1 };
      found.push(job);
      return;
    }
    if (!job) return;
    job.keyIndent ??= indent;
    if (indent !== job.keyIndent) return;
    if (/^\s*uses:\s+\.\/\.github\/workflows\/[\w.-]+\.ya?ml\s*(?:#.*)?$/.test(line))
      job.callsWorkflow = true;
    const timeout = /^\s*timeout-minutes:\s*(.*?)\s*(?:#.*)?$/.exec(line);
    if (timeout) job.timeout = timeout[1];
  });
  return found
    .filter(({ callsWorkflow }) => !callsWorkflow)
    .map(({ name, line, timeout }) => ({ name, line, timeout }));
};

export const findings = (file, text) =>
  jobs(text).flatMap(({ name, line, timeout }) => {
    if (timeout === undefined) return [`${file}:${line}  the job ${name} has no timeout-minutes`];
    if (timeout === MATRIX_TIMEOUT) return [];
    if (!/^\d+$/.test(timeout)) {
      return [
        `${file}:${line}  the job ${name} has timeout-minutes: ${timeout}, not a plain number`,
      ];
    }
    const minutes = Number(timeout);
    const most = LONGER[`${file}#${name}`]?.minutes ?? MOST_MINUTES;
    if (minutes < 1 || minutes > most) {
      return [`${file}:${line}  the job ${name} has timeout-minutes: ${timeout}`];
    }
    return [];
  });

const workflows = (repo) =>
  readdirSync(path.join(repo, FOLDER))
    .filter((name) => /\.ya?ml$/.test(name))
    .sort()
    .map((name) => `${FOLDER}/${name}`);

export const main = ({
  error = console.error,
  log = console.log,
  repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'),
  files = workflows(repo),
  read = (file) => readFileSync(path.join(repo, file), 'utf8'),
} = {}) => {
  const texts = files.map((file) => [file, read(file)]);
  const count = texts.reduce((sum, [, text]) => sum + jobs(text).length, 0);
  if (count === 0) {
    error(`No job was found in ${FOLDER}, so the check cannot tell.`);
    return 2;
  }
  const found = texts.flatMap(([file, text]) => findings(file, text));
  if (found.length > 0) {
    for (const line of found) error(line);
    error(
      `\nEvery job needs timeout-minutes from 1 to ${MOST_MINUTES}, or ${MATRIX_TIMEOUT} from a planned matrix, or the minutes LONGER gives it with its reason: a job that runs longer is aborted. Make a job that needs longer faster, or split it into shards (docs/deployment.md § Changing the shards).`,
    );
    return 1;
  }
  log(
    `timeouts: ${count} jobs in ${FOLDER} stop after at most ${MOST_MINUTES} minutes, ${Object.keys(LONGER).join(', ')} after its own.`,
  );
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
