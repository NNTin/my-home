import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { spawnToFile } from './tool';

const PROGRAM = `echo one
until [ -e "$GATE" ]; do sleep 0.05; done
echo two
printf 'caf\\303\\251 said on stderr\\n' >&2
exit 3`;

describe('spawnToFile', () => {
  it('hands on what the program prints while it still runs, and logs the same', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tool-'));
    const gate = path.join(dir, 'gate');
    const log = path.join(dir, 'log');
    const said: string[] = [];
    const code = await spawnToFile(
      'bash',
      ['-c', PROGRAM],
      { ...process.env, GATE: gate },
      log,
      undefined,
      (text) => {
        said.push(text);
        if (said.join('').includes('one\n')) writeFileSync(gate, '');
      },
    );
    expect(code).toBe(3);
    expect(said[0]).toBe('one\n');
    expect(said.join('')).toContain('two\n');
    expect(said.join('')).toContain('café said on stderr\n');
    expect(readFileSync(log, 'utf8').split('\n').sort()).toEqual(said.join('').split('\n').sort());
  });

  it('keeps stderr out of what it hands on when stderr has a log of its own, and needs no listener', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tool-'));
    const log = path.join(dir, 'log');
    const errors = path.join(dir, 'errors');
    expect(
      await spawnToFile('bash', ['-c', 'echo out; echo err >&2'], process.env, log, errors),
    ).toBe(0);
    expect(readFileSync(log, 'utf8')).toBe('out\n');
    expect(readFileSync(errors, 'utf8')).toBe('err\n');
  });

  it('answers only once the stderr log is written, however long that takes', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tool-'));
    const errors = path.join(dir, 'errors');
    execFileSync('mkfifo', [errors]);
    let answered = false;
    const run = spawnToFile(
      'bash',
      ['-c', 'echo out; echo err >&2'],
      process.env,
      path.join(dir, 'log'),
      errors,
    ).then((code) => {
      answered = true;
      return code;
    });
    await vi.waitFor(() => expect(readFileSync(path.join(dir, 'log'), 'utf8')).toBe('out\n'));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(answered).toBe(false);
    expect(await readFile(errors, 'utf8')).toBe('err\n');
    expect(await run).toBe(0);
  });
});
