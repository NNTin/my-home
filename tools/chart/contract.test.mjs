// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chartVersion,
  count,
  defaultChecks,
  documents,
  environmentChecks,
  firstFailure,
  releaseChecks,
  windows,
} from './contract.mjs';

test('a window holds the matching line and the lines after it, once each', () => {
  const text = ['a', 'name: X', 'name: X', 'value: 1', 'b', 'c'].join('\n');
  assert.deepEqual(windows(text, /name: X/, 1), ['name: X', 'name: X', 'value: 1']);
  assert.deepEqual(windows(text, /c/, 3), ['c']);
  assert.deepEqual(windows(text, /nothing/, 1), []);
});

test('count counts the lines that match', () => {
  assert.equal(count(['a', 'ab', 'b'], /a/), 2);
});

test('documents split at a line of three dashes only', () => {
  assert.deepEqual(documents('a\n---\nb: ---\n---\nc'), ['a', 'b: ---', 'c']);
});

test('the first failing check names the failure, and none fail when all pass', () => {
  assert.equal(
    firstFailure([
      ['one', () => true],
      ['two', () => false],
      ['three', () => false],
    ]),
    'two',
  );
  assert.equal(firstFailure([['one', () => true]]), null);
});

/** @param {string} environment @param {string} origin */
const pod = (environment, origin) =>
  [
    'kind: Deployment',
    '        - name: AGENT_USERNAMES',
    '          value: "nntin-bot"',
    '        - name: ENVIRONMENT_NAME',
    `          value: "${environment}"`,
    '        - name: PUBLIC_ORIGIN',
    `          value: "${origin}"`,
    '        - name: MCP_ENABLED',
    '          value: "true"',
    '        - name: MCP_APP_ENABLED',
    '          value: "true"',
    '        - name: RENDER_URL',
    '          value: "http://my-home-render:3100"',
  ].join('\n');

const render = [
  'kind: Deployment',
  'metadata:',
  '  name: my-home-render',
  'spec:',
  '  strategy:',
  '    rollingUpdate: {maxSurge: 0, maxUnavailable: 1}',
  '      image: "ghcr.io/nntin/my-home-render@sha256:3333"',
].join('\n');

const policy = [
  'kind: NetworkPolicy',
  '  podSelector: {matchLabels: {app.kubernetes.io/component: render}}',
  '  policyTypes: [Ingress, Egress]',
  '  egress: []',
].join('\n');

/** @param {string} environment @param {string} origin */
const stamped = (environment, origin, extra = '') =>
  ['', pod(environment, origin), pod(environment, origin), render, policy + extra].join('\n---\n');

test('an environment passes when every api pod states it and the render pod is fenced', () => {
  assert.equal(
    firstFailure(
      environmentChecks('staging', stamped('staging', 'https://home-staging.nntin.xyz')),
    ),
    null,
  );
  assert.equal(
    firstFailure(environmentChecks('production', stamped('production', 'https://home.nntin.xyz'))),
    null,
  );
});

test('an environment fails on the first broken rule, by name', () => {
  assert.equal(
    firstFailure(
      environmentChecks('production', stamped('production', 'https://home-staging.nntin.xyz')),
    ),
    'production: public origin is not https://home.nntin.xyz',
  );
  const onePodWithout = [
    '',
    pod('staging', 'https://home-staging.nntin.xyz'),
    pod('staging', 'x').replace(/ENVIRONMENT_NAME/, 'OTHER'),
  ]
    .concat([render, policy])
    .join('\n---\n');
  assert.equal(
    firstFailure(environmentChecks('staging', onePodWithout)),
    'staging: every api pod must state its environment',
  );
  assert.equal(
    firstFailure(
      environmentChecks(
        'staging',
        stamped('staging', 'https://home-staging.nntin.xyz').replace('maxSurge: 0', 'maxSurge: 1'),
      ),
    ),
    'staging: the render pod must be replaced, not doubled, while it rolls',
  );
  assert.equal(
    firstFailure(
      environmentChecks(
        'staging',
        stamped('staging', 'https://home-staging.nntin.xyz', '\nkind: Ingress'),
      ),
    ),
    'staging: chart renders infrastructure kinds',
  );
});

test('a render deployment elsewhere in the text does not stand in for its own document', () => {
  const split = stamped('staging', 'https://home-staging.nntin.xyz').replace(
    'rollingUpdate: {maxSurge: 0, maxUnavailable: 1}',
    'rollingUpdate: {maxSurge: 1}',
  );
  const elsewhere = `${split}\n---\nkind: Service\n  rollingUpdate: {maxSurge: 0, maxUnavailable: 1}`;
  assert.equal(
    firstFailure(environmentChecks('staging', elsewhere)),
    'staging: the render pod must be replaced, not doubled, while it rolls',
  );
});

test('a value two lines below its name is outside the window of the name', () => {
  const base = [
    'image: "ghcr.io/nntin/my-home-api@sha256:1111"',
    'image: "ghcr.io/nntin/my-home-web@sha256:2222"',
    'helm.sh/hook: pre-install,pre-upgrade',
    'command: [node, dist/release.js]',
    '- name: HOME_FILES',
    '  value: "home.json"',
    '- name: MIGRATE_ON_START',
    '  value: "false"',
    '- name: AGENT_USERNAMES',
    '  value: "nntin-bot"',
    'livenessProbe:',
    '  httpGet: {path: /api/health/live, port: http}',
    'readinessProbe:',
    '  httpGet: {path: /api/health, port: http}',
    '- name: ANDROID_PRINCIPAL_HEADER',
    '  value: "username"',
    '- name: ANDROID_CONTEXT_SIGNING_KEY',
    '  valueFrom:',
    '    secretKeyRef: {name: android, key: key,',
    '      optional: true}',
  ].join('\n');
  assert.equal(firstFailure(defaultChecks(base)), null);
  assert.equal(
    firstFailure(
      defaultChecks(
        base.replace('- name: MIGRATE_ON_START', '- name: MIGRATE_ON_START\n  comment: x'),
      ),
    ),
    'api migrates on start',
  );
});

test('the chart version is read from its top-level line, without quotes', () => {
  assert.equal(
    chartVersion('apiVersion: v2\nname: my-home\nversion: "1.2.3"\nappVersion: x\n'),
    '1.2.3',
  );
});

test('every pod that states the commit states the chart version', () => {
  /** @param {string} release */
  const pod = (release) =>
    `- name: APP_COMMIT\n  value: "abc"\n- name: APP_RELEASE\n  value: "${release}"`;
  assert.equal(firstFailure(releaseChecks(`${pod('1.2.3')}\n${pod('1.2.3')}`, '1.2.3')), null);
  assert.notEqual(firstFailure(releaseChecks(`${pod('1.2.3')}\n${pod('1.2.4')}`, '1.2.3')), null);
  assert.notEqual(firstFailure(releaseChecks(pod('1x2x3'), '1.2.3')), null);
});
