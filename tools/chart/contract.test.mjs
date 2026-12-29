// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  backupJobsChecks,
  chartVersion,
  count,
  defaultChecks,
  documents,
  environmentChecks,
  firstFailure,
  INTERNAL,
  internalChecks,
  masksOffChecks,
  releaseChecks,
  renderReleaseChecks,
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
    '        - name: AGENT_HQ_LIVE',
    `          value: "${environment === 'staging'}"`,
    '        - name: WEB_URL',
    '          value: "http://my-home-web:8080"',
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

/** @param {string} component */
const policyOf = (component) =>
  [
    'kind: NetworkPolicy',
    `  podSelector: {matchLabels: {app.kubernetes.io/component: ${component}}}`,
    '  policyTypes: [Ingress, Egress]',
    '  ingress:',
    '    - from:',
    '        - podSelector: {matchLabels: {app.kubernetes.io/component: api}}',
    '  egress: []',
  ].join('\n');
const policy = policyOf('render');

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

test('AGENT_HQ_LIVE is on for staging only', () => {
  assert.equal(
    firstFailure(
      environmentChecks(
        'production',
        stamped('production', 'https://home.nntin.xyz').replaceAll(
          'value: "false"',
          'value: "true"',
        ),
      ),
    ),
    'production: AGENT_HQ_LIVE is not false',
  );
  assert.equal(
    firstFailure(
      environmentChecks(
        'staging',
        stamped('staging', 'https://home-staging.nntin.xyz').replace('AGENT_HQ_LIVE', 'OTHER'),
      ),
    ),
    'staging: AGENT_HQ_LIVE is not true',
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
    '- name: API_REQUIRED_GROUPS',
    '  value: "authentik Admins,my-home-users"',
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
  assert.equal(
    firstFailure(defaultChecks(base.replace(',my-home-users"', '"'))),
    'the api must admit only the groups of the edge',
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
  assert.notEqual(
    firstFailure(
      releaseChecks(`- name: APP_COMMIT\n  value: "abc"\n---\n${pod('1.2.3')}`, '1.2.3'),
    ),
    null,
  );
});

test('the render pod states the chart version, which the deploy waits for', () => {
  const stating = `${render}\n        - name: APP_RELEASE\n          value: "1.2.3"`;
  const failure =
    'staging: the render pod must state the chart version as APP_RELEASE: the deploy waits for the render service of the release';
  /** @param {string} text */
  const check = (text) => firstFailure(renderReleaseChecks('staging', text, '1.2.3'));
  assert.equal(check(`kind: Service\n---\n${stating}`), null);
  assert.equal(check(render), failure);
  assert.equal(check(stating.replace('1.2.3', '1.2.2')), failure);
  assert.equal(check('kind: Deployment\n  name: my-home-api'), failure, 'no render pod at all');
  assert.equal(check(`${stating}\n---\n${stating}`), failure);
});

/** @param {(masks: string) => string} [change] */
const withMasks = (change = (masks) => masks) => {
  const base = stamped('staging', 'https://home-staging.nntin.xyz').replaceAll(
    '        - name: RENDER_URL',
    '        - name: MASKS_URL\n          value: "http://my-home-masks:3200"\n        - name: RENDER_URL',
  );
  const masks = [render.replaceAll('render', 'masks').replace('3333', '5555'), policyOf('masks')];
  return `${base}\n---\n${change(masks.join('\n---\n'))}`;
};

test('the masks service is fenced like the render service, beside it', () => {
  assert.equal(firstFailure(environmentChecks('staging', withMasks())), null);
  assert.equal(firstFailure(internalChecks('staging', withMasks(), INTERNAL.masks)), null);
});

test('a masks service with a way out, an open door or no policy of its own fails by name', () => {
  for (const [from, to, why] of /** @type {const} */ ([
    ['egress: []', 'egress: [{}]', 'staging: the masks pod must have no way out'],
    ['[Ingress, Egress]', '[Ingress]', 'must hold both directions'],
    ['component: api', 'component: web', 'staging: only the api may reach the masks pod'],
    ['    - from:', '    - from:\n    - from:', 'staging: only the api may reach the masks pod'],
    ['component: masks}', 'component: other}', 'needs one network policy that selects its pod'],
    ['maxSurge: 0', 'maxSurge: 1', 'staging: the masks pod must be replaced, not doubled'],
    ['sha256:5555', 'sha256:3333', 'staging: masks image is not pinned by digest'],
  ])) {
    const text = withMasks((masks) => masks.replace(from, to));
    assert.equal(firstFailure(environmentChecks('staging', text)), null, 'render is untouched');
    const failure = firstFailure(internalChecks('staging', text, INTERNAL.masks)) ?? '';
    assert.ok(failure.includes(why), `${from}: ${failure}`);
  }
});

test('a masks service that is on without being switched on fails', () => {
  const off = stamped('production', 'https://home.nntin.xyz');
  assert.equal(firstFailure(masksOffChecks('production', off)), null);
  assert.equal(
    firstFailure(masksOffChecks('production', withMasks())),
    'production: the masks service runs although it is off by default',
  );
});

const apiPod = (extra = '') =>
  [
    'kind: Deployment',
    'metadata:',
    '  name: my-home-api',
    'spec:',
    '      serviceAccountName: my-home-api',
    '      automountServiceAccountToken: true',
    '        - name: BACKUP_JOBS',
    '          value: "true"',
    extra,
  ].join('\n');
const releaseJob = ['kind: Job', '      automountServiceAccountToken: false'].join('\n');
const account = [
  'kind: ServiceAccount',
  'metadata:',
  '  name: my-home-api',
  'automountServiceAccountToken: false',
].join('\n');
const role = (
  rules = ['  - apiGroups: [batch]', '    resources: [jobs]', '    verbs: [get, list]'],
) =>
  ['kind: Role', 'metadata:', '  name: my-home-backup-jobs-reader', 'rules:', ...rules].join('\n');
const binding = [
  'kind: RoleBinding',
  'metadata:',
  '  name: my-home-backup-jobs-reader',
  'subjects:',
  '  - kind: ServiceAccount',
  '    name: my-home-api',
  '    namespace: my-home',
  'roleRef:',
  '  apiGroup: rbac.authorization.k8s.io',
  '  kind: Role',
  '  name: my-home-backup-jobs-reader',
].join('\n');
/** @param {string[]} parts */
const manifests = (...parts) => ['', ...parts].join('\n---\n');

test('staging reads the backup Jobs with a ServiceAccount of the api, allowed only get and list of Jobs', () => {
  const whole = manifests(apiPod(), releaseJob, account, role(), binding);
  assert.equal(firstFailure(backupJobsChecks('staging', whole)), null);
  assert.equal(
    firstFailure(
      backupJobsChecks(
        'staging',
        manifests(apiPod().replace('BACKUP_JOBS', 'X'), releaseJob, account, role(), binding),
      ),
    ),
    'staging: the api must read the backup Jobs',
  );
  assert.equal(
    firstFailure(
      backupJobsChecks(
        'staging',
        manifests(apiPod(), releaseJob.replace('false', 'true'), account, role(), binding),
      ),
    ),
    'staging: only the api pod may mount a ServiceAccount token, its own',
  );
  assert.equal(
    firstFailure(
      backupJobsChecks(
        'staging',
        manifests(apiPod(), releaseJob, account.replace('false', 'true'), role(), binding),
      ),
    ),
    'staging: only the api pod may mount a ServiceAccount token, its own',
  );
  for (const rules of [
    ['  - apiGroups: [batch]', '    resources: [jobs]', '    verbs: [get, list, watch, delete]'],
    [
      '  - apiGroups: [batch]',
      '    resources: [jobs]',
      '    verbs: [get, list]',
      '  - apiGroups: [""]',
      '    resources: [secrets]',
      '    verbs: [get]',
    ],
    ['  - apiGroups: [batch]', '    resources: [jobs, cronjobs]', '    verbs: [get, list]'],
    ['  - apiGroups: ["*"]', '    resources: [jobs]', '    verbs: [get, list]'],
  ])
    assert.equal(
      firstFailure(
        backupJobsChecks('staging', manifests(apiPod(), releaseJob, account, role(rules), binding)),
      ),
      'staging: the backup Role may only get and list batch Jobs in the namespace',
      rules.join(' '),
    );
  assert.equal(
    firstFailure(
      backupJobsChecks(
        'staging',
        manifests(apiPod(), releaseJob, account, role(), binding, 'kind: ClusterRole'),
      ),
    ),
    'staging: the backup Role may only get and list batch Jobs in the namespace',
  );
  assert.equal(
    firstFailure(
      backupJobsChecks(
        'staging',
        manifests(
          apiPod(),
          releaseJob,
          account,
          role(),
          binding.replace(
            '  - kind: ServiceAccount',
            '  - kind: Group\n    name: x\n  - kind: ServiceAccount',
          ),
        ),
      ),
    ),
    "staging: the backup Role must be bound to the api's ServiceAccount only",
  );
});

test('production and a chart without an environment give no pod access to the Kubernetes API', () => {
  const plain = manifests(
    apiPod().replace(
      /\n.*serviceAccountName.*\n.*automount.*\n.*BACKUP_JOBS\n.*/,
      '\n      automountServiceAccountToken: false',
    ),
    releaseJob,
  );
  assert.equal(firstFailure(backupJobsChecks('production', plain)), null);
  assert.equal(firstFailure(backupJobsChecks('', plain)), null);
  assert.equal(
    firstFailure(
      backupJobsChecks('production', manifests(apiPod(), releaseJob, account, role(), binding)),
    ),
    'production: the chart gives a pod access to the Kubernetes API',
  );
});
