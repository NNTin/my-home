// @ts-check
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const NAME = 'masks-smoke';
const KNOWN_LINES = [
  /^masks listens on \d+$/,
  /^masks: models loaded in \d+ ms$/,
  /device_discovery\.cc:\d+ GetPciBusId\] Skipping pci_bus_id /,
];
const READY_S = 60;
const HEALTHY =
  "fetch('http://127.0.0.1:3200/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))";

export const RUN = [
  ...['run', '-d', '--name', NAME, '--network', 'none', '--read-only', '--cap-drop', 'ALL'],
  ...['--security-opt', 'no-new-privileges:true', '--cpus', '2'],
  ...['--memory', '1g', '--memory-swap', '1g'],
];

/** @typedef {(args: string[], input?: string, both?: boolean) => string} Docker */

/** @param {number} bytes */
const megabytes = (bytes) => `${Math.round(bytes / 1e6)} MB`;

const UNPACKED = ['exec', NAME, 'sh', '-c', 'du -skx / 2>/dev/null || true'];

/**
 * @param {string} status
 * @param {string} key
 */
export function memoryOf(status, key) {
  const found = new RegExp(`^${key}:\\s+(\\d+) kB$`, 'm').exec(status);
  if (!found) throw new Error(`the process tells no ${key}`);
  return megabytes(Number(found[1]) * 1024);
}

const COUNTERS = ['exec', NAME, 'cat', '/proc/net/snmp'];
const REACHING = [
  "require('node:net').connect(443,'192.0.2.1').on('error',()=>process.exit(0))",
  "require('node:dns').lookup('masks-smoke.invalid',()=>process.exit(0))",
];

/**
 * @param {string} snmp
 * @param {string} protocol
 * @param {string} counter
 */
function counted(snmp, protocol, counter) {
  const [names, values] = snmp
    .split('\n')
    .filter((line) => line.startsWith(`${protocol}:`))
    .map((line) => line.trim().split(/\s+/));
  const count = Number(values?.[names?.indexOf(counter) ?? -1]);
  if (!Number.isInteger(count)) throw new Error(`the kernel counts no ${protocol} ${counter}`);
  return count;
}

/** @param {string} snmp */
export const reachedOut = (snmp) =>
  counted(snmp, 'Ip', 'OutNoRoutes') + counted(snmp, 'Udp', 'OutDatagrams');

/** @param {{size: string, rest: string, after: string, peak: string, answered: string}} seen */
export const summary = ({ size, rest, after, peak, answered }) =>
  [
    '### The masks service in the image smoke',
    '',
    '| Image | Memory at rest | after the crops | at the peak | A crop on 2 CPUs |',
    '| --- | --- | --- | --- | --- |',
    `| ${size} | ${rest} | ${after} | ${peak} | ${answered} |`,
    '',
  ].join('\n');

/**
 * @param {string} log
 * @param {string} changed
 */
export function kept(log, changed) {
  const wrong = log
    .split('\n')
    .filter((line) => line && !KNOWN_LINES.some((known) => known.test(line)))
    .map((line) => `the log says "${line.slice(0, 200)}"`);
  if (changed.trim()) wrong.push(`files changed: ${changed.trim().split('\n').join(', ')}`);
  return wrong;
}

/**
 * @param {string} image
 * @param {Docker} docker
 * @param {string} smoke
 * @param {() => Promise<unknown>} wait
 */
export async function smokeImage(image, docker, smoke, wait = () => sleep(1000)) {
  const status = () => docker(['exec', NAME, 'cat', '/proc/1/status']);
  const healthy = () => {
    try {
      docker(['exec', NAME, 'node', '-e', HEALTHY]);
      return true;
    } catch {
      return false;
    }
  };
  docker([...RUN, image]);
  try {
    let ready = healthy();
    for (let n = 0; !ready && n < READY_S; n++) {
      await wait();
      ready = healthy();
    }
    if (!ready)
      throw new Error(`not ready in ${READY_S} s:\n${docker(['logs', NAME], undefined, true)}`);
    const rest = memoryOf(status(), 'VmRSS');
    const answered = docker(['exec', '-i', NAME, 'node', '--input-type=module', '-'], smoke).trim();
    const pulled = Number(docker(['image', 'inspect', image, '--format', '{{.Size}}']));
    const size = `${megabytes(pulled)}, ${megabytes(parseInt(docker(UNPACKED), 10) * 1024)} unpacked`;
    const now = status();
    const seen = { after: memoryOf(now, 'VmRSS'), peak: memoryOf(now, 'VmHWM') };
    const wrong = kept(docker(['logs', NAME], undefined, true), docker(['diff', NAME]));
    let tries = reachedOut(docker(COUNTERS));
    if (tries) wrong.push(`${tries} packets tried to leave the service`);
    for (const attempt of REACHING) {
      docker(['exec', NAME, 'node', '-e', attempt]);
      const more = reachedOut(docker(COUNTERS));
      if (more <= tries) wrong.push(`this would have gone unseen: ${attempt}`);
      tries = more;
    }
    if (wrong.length) throw new Error(wrong.join('; '));
    return summary({ size, rest, answered, ...seen });
  } finally {
    docker(['rm', '-f', NAME]);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const image = process.argv[2];
  if (!image) throw new Error('usage: node tools/ci/masks-smoke.mjs <image>');
  const script = fileURLToPath(new URL('../../apps/masks/smoke.mjs', import.meta.url));
  /** @type {Docker} */
  const docker = (args, input, both = false) => {
    const done = spawnSync('docker', args, {
      encoding: 'utf8',
      ...(input !== undefined && { input }),
    });
    if (done.status !== 0)
      throw new Error(`docker ${args.slice(0, 3).join(' ')}: ${done.stderr || done.error}`);
    return both ? done.stdout + done.stderr : done.stdout;
  };
  const text = await smokeImage(image, docker, readFileSync(script, 'utf8'));
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
}
