import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LIMITS, measure, problems } from './check-agents-md.mjs';

const script = fileURLToPath(new URL('./check-agents-md.mjs', import.meta.url));
let work = '';
after(() => rmSync(work, { recursive: true, force: true }));

const text = (lines, words) => {
  const perLine = Math.floor(words / lines);
  const rest = words - perLine * lines;
  return (
    Array.from({ length: lines }, (_, index) =>
      Array.from({ length: perLine + (index < rest ? 1 : 0) }, () => 'rule').join(' '),
    ).join('\n') + '\n'
  );
};

const repo = ({ lines, words, claude = 'link' }) => {
  writeFileSync(path.join(work, 'AGENTS.md'), text(lines, words));
  if (claude === 'link') symlinkSync('AGENTS.md', path.join(work, 'CLAUDE.md'));
  if (claude === 'file') writeFileSync(path.join(work, 'CLAUDE.md'), text(lines, words));
  if (claude === 'elsewhere') symlinkSync('README.md', path.join(work, 'CLAUDE.md'));
  return work;
};

beforeEach(() => {
  rmSync(work, { recursive: true, force: true });
  work = mkdtempSync(path.join(tmpdir(), 'check-agents-md-'));
});

describe('measure', () => {
  it('counts lines and words separated by white space', () => {
    assert.deepEqual(measure('# A\n\n- one two\n'), { lines: 3, words: 5 });
    assert.deepEqual(measure('no newline'), { lines: 1, words: 2 });
  });
});

describe('the check', () => {
  it('passes the trimmed file with CLAUDE.md linked to it', () => {
    assert.deepEqual(problems(repo({ lines: 77, words: 601 })), []);
  });

  it('passes a file at the limits', () => {
    assert.deepEqual(problems(repo({ lines: LIMITS.lines, words: LIMITS.words })), []);
  });

  it('fails the file as it was before the trim, 265 lines and 3,370 words, naming where text goes', () => {
    const found = problems(repo({ lines: 265, words: 3370 }));
    assert.equal(found.length, 2);
    assert.match(found[0], new RegExp(`AGENTS\\.md has 265 lines, more than ${LIMITS.lines}`));
    assert.match(found[1], new RegExp(`AGENTS\\.md has 3370 words, more than ${LIMITS.words}`));
    assert.match(found[0], /docs\/.*\.claude\/skills\/.*check/);
  });

  it('fails one line too many', () => {
    assert.match(
      problems(repo({ lines: LIMITS.lines + 1, words: 500 }))[0],
      new RegExp(`${LIMITS.lines + 1} lines`),
    );
  });

  it('fails a CLAUDE.md that is a copy, missing or linked elsewhere', () => {
    for (const claude of ['file', 'none', 'elsewhere']) {
      rmSync(work, { recursive: true, force: true });
      work = mkdtempSync(path.join(tmpdir(), 'check-agents-md-'));
      assert.deepEqual(
        problems(repo({ lines: 50, words: 300, claude })),
        ['CLAUDE.md must be a symlink to AGENTS.md: rm CLAUDE.md && ln -s AGENTS.md CLAUDE.md'],
        claude,
      );
    }
  });

  it('runs from the repository root and exits 1 on a problem', () => {
    repo({ lines: 265, words: 3370 });
    spawnSync('git', ['init', '-q'], { cwd: work });
    const result = spawnSync(process.execPath, [script], { cwd: work, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /265 lines/);
  });
});
