import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { dependabotUpdates, findings, main } from './check-dependency-bots.mjs';

const renovate = (change = {}) => ({
  baseBranchPatterns: ['develop'],
  vulnerabilityAlerts: { enabled: false },
  enabledManagers: ['npm', 'github-actions', 'gradle'],
  packageRules: [
    {
      matchDepTypes: ['devDependencies'],
      matchUpdateTypes: ['minor', 'patch'],
      automerge: true,
    },
  ],
  ...change,
});

const entry = (ecosystem, { limit = '0', extra = [], security = true } = {}) => [
  `  - package-ecosystem: ${ecosystem}`,
  '    directory: /',
  '    schedule:',
  '      interval: weekly',
  `    open-pull-requests-limit: ${limit}`,
  ...extra,
  '    groups:',
  '      security:',
  `        applies-to: ${security ? 'security-updates' : 'version-updates'}`,
  "        patterns: ['*']",
];

const dependabot = (...entries) => ['version: 2', 'updates:', ...entries.flat(), ''].join('\n');

const fine = dependabot(entry('npm'), entry('github-actions'), entry('gradle'));

describe('Dependabot and Renovate never open the same update', () => {
  it('holds for security-only Dependabot and version-only Renovate', () => {
    assert.deepEqual(findings({ renovate: renovate(), dependabot: fine }), []);
  });

  it('reads each update entry of dependabot.yml', () => {
    const updates = dependabotUpdates(fine);
    assert.deepEqual(
      updates.map(({ ecosystem, keys, securityGroup }) => [
        ecosystem,
        keys['open-pull-requests-limit'],
        securityGroup,
      ]),
      [
        ['npm', '0', true],
        ['github-actions', '0', true],
        ['gradle', '0', true],
      ],
    );
  });

  it('refuses Renovate vulnerability alerts', () => {
    const [found] = findings({
      renovate: renovate({ vulnerabilityAlerts: { enabled: true } }),
      dependabot: fine,
    });
    assert.match(found, /vulnerabilityAlerts/);
    assert.match(
      findings({ renovate: renovate({ vulnerabilityAlerts: undefined }), dependabot: fine })[0],
      /vulnerabilityAlerts/,
    );
    assert.match(
      findings({ renovate: renovate({ osvVulnerabilityAlerts: true }), dependabot: fine })[0],
      /osvVulnerabilityAlerts/,
    );
  });

  it('refuses Dependabot version updates', () => {
    const found = findings({
      renovate: renovate(),
      dependabot: dependabot(entry('npm', { limit: '5' })),
    });
    assert.deepEqual(found.length, 1);
    assert.match(found[0], /npm opens version updates/);
  });

  it('refuses a target-branch and a missing security group', () => {
    const found = findings({
      renovate: renovate(),
      dependabot: dependabot(
        entry('npm', { extra: ['    target-branch: develop'], security: false }),
      ),
    });
    assert.deepEqual(found.length, 2);
    assert.match(found[0], /target-branch/);
    assert.match(found[1], /no group that applies to security-updates/);
  });

  it('refuses an ecosystem Renovate does not update', () => {
    const found = findings({
      renovate: renovate({ enabledManagers: ['npm', 'github-actions'] }),
      dependabot: fine,
    });
    assert.deepEqual(found, [
      '.github/dependabot.yml: gradle has no Renovate manager (gradle) for its version updates',
    ]);
    assert.match(
      findings({ renovate: renovate(), dependabot: dependabot(entry('pip')) })[0],
      /does not know/,
    );
  });

  it('refuses a pull request to another branch than develop', () => {
    assert.match(
      findings({ renovate: renovate({ baseBranchPatterns: ['main'] }), dependabot: fine })[0],
      /baseBranchPatterns/,
    );
  });
});

describe('Renovate merges only what CI proves', () => {
  const rule = (change) =>
    renovate({ packageRules: [{ ...renovate().packageRules[0], ...change }] });

  it('refuses automerge for every update', () => {
    assert.match(
      findings({ renovate: renovate({ automerge: true }), dependabot: fine })[0],
      /every update/,
    );
  });

  it('refuses automerge of a major or of an unnamed update type', () => {
    assert.match(
      findings({ renovate: rule({ matchUpdateTypes: ['minor', 'major'] }), dependabot: fine })[0],
      /major/,
    );
    assert.match(
      findings({ renovate: rule({ matchUpdateTypes: undefined }), dependabot: fine })[0],
      /major/,
    );
  });

  it('refuses automerge of runtime dependencies', () => {
    assert.match(
      findings({ renovate: rule({ matchDepTypes: ['dependencies'] }), dependabot: fine })[0],
      /more than devDependencies/,
    );
    assert.match(
      findings({ renovate: rule({ matchDepTypes: undefined }), dependabot: fine })[0],
      /more than devDependencies/,
    );
  });

  it('ignores a rule that turns automerge off', () => {
    assert.deepEqual(
      findings({
        renovate: rule({ automerge: false, matchDepTypes: undefined }),
        dependabot: fine,
      }),
      [],
    );
  });
});

describe('the repository', () => {
  it("passes with this repository's files", () => {
    const lines = [];
    const code = main({ log: (line) => lines.push(line), error: (line) => lines.push(line) });
    assert.equal(code, 0, lines.join('\n'));
  });

  it('fails and names each finding', () => {
    const errors = [];
    const files = {
      'renovate.json': JSON.stringify(renovate({ vulnerabilityAlerts: {} })),
      '.github/dependabot.yml': fine,
    };
    assert.equal(
      main({ error: (line) => errors.push(line), log: () => {}, read: (file) => files[file] }),
      1,
    );
    assert.equal(errors.length, 1);
  });

  it('keeps the real dependabot.yml readable by this check', () => {
    const text = readFileSync(new URL('../../.github/dependabot.yml', import.meta.url), 'utf8');
    assert.deepEqual(
      dependabotUpdates(text).map(({ ecosystem }) => ecosystem),
      ['npm', 'github-actions', 'gradle'],
    );
  });
});
