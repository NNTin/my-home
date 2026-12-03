import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseEnvironment } from './environment';
import { CheckError, type Command, EXIT, EXIT_MEANING, execute, UsageError } from './exit';
import { redact } from './redact';
import { captureIo } from './testing';

function command(main: Command['main']): Command {
  return { name: 'thing.sh', usage: 'thing.sh <x>', main };
}

describe('execute', () => {
  it('maps an outcome to its code', async () => {
    expect(
      await execute(
        command(async () => 'broken'),
        [],
        captureIo(),
      ),
    ).toBe(4);
    expect(
      await execute(
        command(async () => ({ code: 9 })),
        [],
        captureIo(),
      ),
    ).toBe(9);
  });

  it('prints the usage for --help and exits 0', async () => {
    const io = captureIo();
    expect(
      await execute(
        command(async () => 'broken'),
        ['--help'],
        io,
      ),
    ).toBe(0);
    expect(io.output()).toBe('thing.sh <x>\n');
  });

  it('exits 2 with the usage on a usage error', async () => {
    const io = captureIo();
    const code = await execute(
      command(async () => {
        throw new UsageError('bad');
      }),
      [],
      io,
    );
    expect(code).toBe(EXIT.usage);
    expect(io.errors()).toBe('thing.sh: bad\nthing.sh <x>\n');
  });

  it('never reads a crash as an answer: any error is 1, the check could not run', async () => {
    for (const error of [new CheckError('x'), new TypeError('y'), 'z']) {
      const code = await execute(
        command(async () => {
          throw error;
        }),
        [],
        captureIo(),
      );
      expect(code).toBe(EXIT.error);
    }
  });

  it('redacts tokens in error messages', async () => {
    const io = captureIo();
    await execute(
      command(async () => {
        throw new Error('bad ghp_abcdefghijklmnop and eyJa.eyJb.sig');
      }),
      [],
      io,
    );
    expect(io.errors()).toBe('thing.sh: bad [redacted-github-token] and [redacted-jwt]\n');
  });
});

describe('the exit codes', () => {
  it('give each meaning one code', () => {
    const codes = Object.values(EXIT);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("are the table of the skill's SKILL.md", () => {
    const skill = readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8');
    const section = skill.split('\n## Exit codes\n')[1]?.split('\n## ')[0] ?? '';
    const rows = [...section.matchAll(/^\| (\d+) +\| (.+?) +\|$/gm)].map((row) => [
      Number(row[1]),
      row[2],
    ]);
    const table = Object.entries(EXIT).map(([outcome, code]) => [
      code,
      EXIT_MEANING[outcome as keyof typeof EXIT],
    ]);
    expect(rows).toEqual(table);
  });
});

describe('redact', () => {
  it('removes the secrets it is given', () => {
    expect(redact('a s3cr3t-value b', ['s3cr3t-value', 'short'])).toBe('a [redacted] b');
  });
});

describe('parseEnvironment', () => {
  it('knows the aliases', () => {
    expect(parseEnvironment('stg', ['staging']).host).toBe('home-staging.nntin.xyz');
    expect(parseEnvironment('prod', ['production']).base).toBe('https://home.nntin.xyz');
  });

  it('refuses an environment the command does not support, before anything runs', () => {
    expect(() => parseEnvironment('production', ['staging'])).toThrow(UsageError);
    expect(() => parseEnvironment('nope', ['staging', 'production'])).toThrow(
      "unknown environment 'nope' (use staging or production)",
    );
  });

  it('needs PREVIEW_HOST for the preview', () => {
    expect(() => parseEnvironment('preview', ['preview'], {})).toThrow(CheckError);
    expect(parseEnvironment('preview', ['preview'], { PREVIEW_HOST: 'p.example' }).base).toBe(
      'https://p.example',
    );
  });
});
