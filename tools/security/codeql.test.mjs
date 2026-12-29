import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const workflow = read('.github/workflows/codeql.yml');
const config = read('.github/codeql/codeql-config.yml');

describe('the CodeQL workflow', () => {
  it('runs on every pull request and on a retargeted one, on develop and weekly', () => {
    const pullRequest = workflow.match(/^ {2}pull_request:\n((?: {4}.*\n)*)/m);
    assert.ok(pullRequest, 'a pull_request trigger');
    assert.doesNotMatch(pullRequest[1], /branches/);
    assert.match(pullRequest[1], /^ {4}types: \[opened, synchronize, reopened, edited\]$/m);
    assert.match(workflow, /push:\n\s+branches: \[develop\]/);
    assert.match(workflow, /schedule:\n\s+- cron: '[^']+'/);
  });

  it('analyses the TypeScript and the workflows, without a build', () => {
    assert.match(workflow, /language: \[javascript-typescript, actions\]/);
    assert.match(workflow, /build-mode: none/);
    assert.match(workflow, /config-file: \.\/\.github\/codeql\/codeql-config\.yml/);
  });

  it('pins every action by its commit', () => {
    const uses = [...workflow.matchAll(/uses: (\S+)/g)].map(([, action]) => action);
    assert.ok(uses.length >= 3);
    for (const action of uses) assert.match(action, /@[0-9a-f]{40}$/, action);
  });

  it('may write security events only, and reads the rest', () => {
    assert.match(workflow, /^permissions:\n {2}contents: read\n/m);
    assert.match(workflow, /security-events: write/);
    assert.doesNotMatch(workflow, /(contents|pull-requests|packages|id-token): write/);
  });
});

describe('the CodeQL configuration', () => {
  it('runs the security-extended queries', () => {
    assert.match(config, /- uses: security-extended/);
  });

  it('covers the source of every service and of the web app, and each folder exists', () => {
    const paths = [...config.split('paths-ignore:')[0].matchAll(/^ {2}- (\S+)$/gm)].map(
      ([, p]) => p,
    );
    for (const needed of ['apps/api/src', 'apps/masks/src', 'apps/render/src', 'apps/web/src'])
      assert.ok(paths.includes(needed), needed);
    for (const path of paths)
      assert.ok(existsSync(new URL(`../../${path}`, import.meta.url)), path);
  });
});
