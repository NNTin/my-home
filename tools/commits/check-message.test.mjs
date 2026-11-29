import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { main, problem } from './check-message.mjs';

const work = mkdtempSync(path.join(tmpdir(), 'check-message-'));
after(() => rmSync(work, { recursive: true, force: true }));
const run = (...args) => {
  const errors = [];
  const status = main(args, { error: (line) => errors.push(line), log: () => {} });
  return { status, errors: errors.join('\n') };
};

describe('a conventional commit message', () => {
  it('has a type, maybe a scope and a !, a colon and a description', () => {
    for (const line of [
      'feat(catalog): garden.hedge, and finish texts out of the main chunk',
      'fix: the wheel turns the view',
      'ci: Bump azure/setup-helm from 4.3.1 to 5.1.0 in the actions group',
      'refactor(web)!: scene primitives',
      'docs(design): drop the citations',
      'refactor(api,shared): one direction between the folders',
    ])
      assert.equal(problem(line), undefined, line);
  });

  it('fails without a type, with an unknown type, a capital type or no space', () => {
    for (const line of [
      'Add the my-home-photo-modelling skill',
      'initial commit',
      'feature: walk mode',
      'Feat: walk mode',
      'fix:the wheel',
      'fix(): the wheel',
      '',
    ])
      assert.match(problem(line), /is not a conventional commit message: <type>\(<scope>\)/, line);
  });

  it('lets git’s own messages through in the commit hook only', () => {
    for (const line of [
      "Merge branch 'main' into x",
      'fixup! fix: the wheel',
      'Revert "feat: walk"',
    ])
      assert.equal(problem(line, { gitMade: true }), undefined, line);
    assert.ok(problem("Merge branch 'main' into x"));
  });

  it("holds every message on main's recent history", () => {
    const subjects = execFileSync('git', ['log', '--format=%s', '-50'], { encoding: 'utf8' })
      .split('\n')
      .filter(Boolean);
    assert.deepEqual(
      subjects.filter((line) => problem(line, { gitMade: true })),
      [],
    );
  });
});

describe('the script', () => {
  it("reads a pull request's title from the event file", () => {
    const event = path.join(work, 'event.json');
    writeFileSync(event, JSON.stringify({ pull_request: { title: 'Walk mode tweaks' } }));
    const result = run('--event', event);
    assert.equal(result.status, 1);
    assert.match(
      result.errors,
      /^the pull request's title "Walk mode tweaks" is not .* squash merge uses the title/,
    );
    writeFileSync(event, JSON.stringify({ pull_request: { title: 'feat(walk): tweaks' } }));
    assert.equal(run('--event', event).status, 0);
  });

  it('reads the first line of a commit message file, past git’s comments', () => {
    const message = path.join(work, 'COMMIT_EDITMSG');
    writeFileSync(
      message,
      '# Please enter the commit message\n\nfix(api): refuse an empty name\n\nbody\n',
    );
    assert.equal(run('--file', message).status, 0);
    writeFileSync(message, 'wip\n');
    assert.equal(run('--file', message).status, 1);
  });

  it('refuses an unknown mode', () => {
    assert.equal(run('--title').status, 2);
  });
});
