import { describe, expect, it } from 'vitest';
import { type RaiseDeps, raiseEnvIssue } from '../commands/raise-env-issue';
import type { Report } from '../env-status/check';
import type { Site } from '../environment';
import { EXIT, execute } from '../exit';
import { captureIo, fakeGh } from '../testing';
import { decide, existingIssue, issueBody } from './decide';

const WRITES = ['issue create', 'issue comment', 'label create'];

function world(state: 'BROKEN' | 'OK' | 'crash', issues: unknown[], labels: unknown) {
  const github = fakeGh((args) => {
    const key = `${args[0]} ${args[1]}`;
    if (key === 'auth status') return '';
    if (key === 'issue list') return issues;
    if (key === 'label list') return labels;
    if (WRITES.includes(key)) return 'https://github.com/NNTin/my-home/issues/1\n';
    return new Error(`unexpected gh ${args.join(' ')}`);
  });
  const check = async (site: Site): Promise<Report> => {
    if (state === 'crash') throw new Error('jq: parse error: Invalid literal at line 1');
    return { site, lines: [`${site.env}  ${site.base}`, `  result   ${state}`], state };
  };
  return { github, check };
}

async function raise(
  state: 'BROKEN' | 'OK' | 'crash',
  args: string[],
  issues: unknown[] = [],
  labels: unknown = [],
) {
  const { github, check } = world(state, issues, labels);
  const deps: RaiseDeps = {
    gh: github.gh,
    repo: 'NNTin/my-home',
    check,
    now: () => new Date('2026-12-03T12:00:00Z'),
  };
  const io = captureIo();
  const code = await execute(
    raiseEnvIssue(() => deps),
    args,
    io,
  );
  return {
    code,
    io,
    writes: github.calls.filter((call) => WRITES.includes(`${call[0]} ${call[1]}`)),
  };
}

describe('decide', () => {
  const report = (state: 'BROKEN' | 'OK') => ({
    kind: 'report' as const,
    report: { site: { env: 'staging' as const, host: 'h', base: 'b' }, lines: [], state },
  });

  it('raises only on BROKEN', () => {
    expect(decide(report('BROKEN'), false)).toBe('raise');
    expect(decide(report('OK'), false)).toBe('refuse');
  });

  it('refuses when the check could not run, unless forced', () => {
    expect(decide({ kind: 'failed', message: 'x' }, false)).toBe('refuse');
    expect(decide({ kind: 'failed', message: 'x' }, true)).toBe('force');
  });
});

describe('existingIssue', () => {
  it('picks the oldest open issue of the environment', () => {
    const issues = [
      { number: 9, title: '[env] staging: b', url: 'u9' },
      { number: 3, title: '[env] staging: a', url: 'u3' },
      { number: 1, title: '[env] production: c', url: 'u1' },
    ];
    expect(existingIssue(issues, 'staging')?.number).toBe(3);
    expect(existingIssue(issues, 'preview')).toBeNull();
  });
});

describe('issueBody', () => {
  it('holds the summary, the details and the status', () => {
    expect(
      issueBody({
        summary: 'health fails',
        env: 'staging',
        base: 'https://home-staging.nntin.xyz',
        checkedAt: new Date('2026-12-03T12:00:00.123Z'),
        details: 'more',
        status: 'env-status.sh staging (exit 4):\nlines',
      }),
    ).toBe(
      [
        'health fails',
        '',
        'Environment: staging (https://home-staging.nntin.xyz), checked 2026-12-03T12:00:00Z.',
        '',
        '```text',
        'more',
        '',
        'env-status.sh staging (exit 4):',
        'lines',
        '```',
        '',
        'Raised by `.claude/skills/my-home-environments/scripts/raise-env-issue.sh`.',
      ].join('\n'),
    );
  });
});

describe('raise-env-issue.sh (raise-env-issue.test.sh)', () => {
  it('BROKEN raises: exit 0, with the status in the body', async () => {
    const { code, io, writes } = await raise('BROKEN', ['--dry-run', 'staging', 'test']);
    expect(code).toBe(EXIT.ok);
    expect(io.output()).toContain("dry run: would create issue '[env] staging: test'");
    expect(io.output()).toContain('env-status.sh staging (exit 4):');
    expect(writes).toEqual([]);
  });

  it('BROKEN without --dry-run creates the label and the issue', async () => {
    const { code, writes } = await raise('BROKEN', ['staging', 'test']);
    expect(code).toBe(EXIT.ok);
    expect(writes.map((call) => `${call[0]} ${call[1]}`)).toEqual(['label create', 'issue create']);
  });

  it('a missing label (gh prints nothing) is created before the issue', async () => {
    const { code, io, writes } = await raise('BROKEN', ['staging', 'test'], [], '');
    expect(code).toBe(EXIT.ok);
    expect(io.errors()).toBe('');
    expect(writes.map((call) => `${call[0]} ${call[1]}`)).toEqual(['label create', 'issue create']);
  });

  it('--dry-run names a missing label (gh prints nothing) it would create', async () => {
    const { code, io, writes } = await raise('BROKEN', ['--dry-run', 'staging', 'test'], [], '\n');
    expect(code).toBe(EXIT.ok);
    expect(io.output()).toContain("dry run: would create label 'environment'");
    expect(writes).toEqual([]);
  });

  it('an existing label is not created again', async () => {
    const { code, writes } = await raise(
      'BROKEN',
      ['staging', 'test'],
      [],
      [{ name: 'environment' }],
    );
    expect(code).toBe(EXIT.ok);
    expect(writes.map((call) => `${call[0]} ${call[1]}`)).toEqual(['issue create']);
  });

  it('a label list that is not JSON is exit 1', async () => {
    const { code, writes } = await raise('BROKEN', ['staging', 'test'], [], 'nope');
    expect(code).toBe(EXIT.error);
    expect(writes).toEqual([]);
  });

  it('not broken: refuses with exit 3', async () => {
    const { code, writes } = await raise('OK', ['--dry-run', 'staging', 'test']);
    expect(code).toBe(EXIT.refused);
    expect(writes).toEqual([]);
  });

  it('a check that crashed (a jq error under set -e) raises nothing: exit 3', async () => {
    const { code, io, writes } = await raise('crash', ['staging', 'test']);
    expect(code).toBe(EXIT.refused);
    expect(io.output()).not.toMatch(/would create issue|would comment/);
    expect(writes).toEqual([]);
  });

  it('--force overrides a check that could not run', async () => {
    const { code, io } = await raise('crash', ['--dry-run', '--force', 'staging', 'test']);
    expect(code).toBe(EXIT.ok);
    expect(io.output()).toContain("dry run: would create issue '[env] staging: test'");
    expect(io.output()).toContain('env-status.sh could not run (exit 1): jq: parse error');
  });

  it('--dry-run names the label and the issue it would create, and writes nothing', async () => {
    const { code, io, writes } = await raise('crash', [
      '--dry-run',
      '--force',
      'production',
      'ghp_secret1234567890 down',
    ]);
    expect(code).toBe(EXIT.ok);
    expect(io.output()).toContain("dry run: would create label 'environment'");
    expect(io.output()).toContain("'[env] production: [redacted-github-token] down'");
    expect(writes).toEqual([]);
  });

  it('comments on the open issue of the environment instead of opening another', async () => {
    const { code, io, writes } = await raise(
      'crash',
      ['--force', 'staging', 'test'],
      [
        {
          number: 5,
          title: '[env] staging: old',
          url: 'https://github.com/NNTin/my-home/issues/5',
        },
      ],
    );
    expect(code).toBe(EXIT.ok);
    expect(writes).toEqual([['issue', 'comment', '5', '-R', 'NNTin/my-home', '--body-file', '-']]);
    expect(io.output()).toContain('issues/1');
  });

  it.each([
    [['staging'], EXIT.usage],
    [['--nope', 'staging', 'x'], EXIT.usage],
    [['preview', 'x'], EXIT.usage],
    [['staging', 'x', '/no/such/file'], EXIT.error],
  ])('%j exits %i', async (args, want) => {
    expect((await raise('OK', args)).code).toBe(want);
  });
});
