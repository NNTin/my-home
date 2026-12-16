// @ts-check
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { kept, memoryOf, RUN, smokeImage } from './masks-smoke.mjs';

const STATUS = 'Name:\tnode\nVmHWM:\t  732000 kB\nVmRSS:\t  225000 kB\n';
const LOG = [
  'masks listens on 3200',
  '2026-12-16 04:00:18 [W:onnxruntime:, device_discovery.cc:95 GetPciBusId] Skipping pci_bus_id for PCI path',
  'masks: models loaded in 700 ms',
  '',
].join('\n');
const TELEMETRY =
  '[W:onnxruntime:, telemetry_1ds.cc:435 Initialize] No readable CA bundle was found';

/** @param {{healthyAfter?: number, log?: string, diff?: string}} options */
function fakeDocker({ healthyAfter = 0, log = LOG, diff = '' } = {}) {
  /** @type {string[][]} */
  const calls = [];
  let asked = 0;
  /** @param {string[]} args */
  const docker = (args) => {
    calls.push(args);
    if (args.includes('-e') && asked++ < healthyAfter) throw new Error('not yet');
    if (args.includes('/proc/1/status')) return STATUS;
    if (args[0] === 'logs') return log;
    if (args[0] === 'diff') return diff;
    if (args.includes('sh')) return '600000\t/\n';
    if (args[0] === 'image') return '512000000\n';
    return args.includes('-i') ? '1300 ms median\n' : '';
  };
  return { calls, docker };
}
const now = async () => {};

describe('the smoke of the masks image', () => {
  it('runs it without a network, a writable file or a capability', () => {
    const line = RUN.join(' ');
    for (const part of ['--network none', '--read-only', '--cap-drop ALL', '--cpus 2'])
      assert.ok(line.includes(part), part);
    assert.ok(!/tmpfs|-v |--volume/.test(line));
  });

  it('tells the size, the memory and the time, and removes the container', async () => {
    const { calls, docker } = fakeDocker({ healthyAfter: 3 });
    const text = await smokeImage('masks:ci', docker, 'the smoke', now);
    assert.match(
      text,
      /\| 512 MB, 614 MB unpacked \| 230 MB \| 230 MB \| 750 MB \| 1300 ms median \|/,
    );
    assert.deepEqual(calls.at(-1), ['rm', '-f', 'masks-smoke']);
  });

  it('fails when the service never starts, logs a line more or changes a file', async () => {
    for (const [options, why] of /** @type {const} */ ([
      [{ healthyAfter: 1000 }, /not ready in 60 s/],
      [{ log: `${LOG}a crop\n` }, /the log says "a crop"/],
      [{ log: `${LOG}${TELEMETRY}\n` }, /the log says ".*telemetry/],
      [{ diff: 'A /tmp/crop.jpg\n' }, /files changed: A \/tmp\/crop\.jpg/],
    ])) {
      const { calls, docker } = fakeDocker(options);
      await assert.rejects(smokeImage('masks:ci', docker, '', now), why);
      assert.deepEqual(calls.at(-1), ['rm', '-f', 'masks-smoke']);
    }
    assert.deepEqual(kept(LOG, ''), []);
  });

  it('refuses a process that tells no memory', () => {
    assert.throws(() => memoryOf('Name:\tnode\n', 'VmRSS'), /tells no VmRSS/);
  });
});
