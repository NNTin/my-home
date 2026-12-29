// @ts-check

/**
 * @param {string} text
 * @param {RegExp} pattern
 * @param {number} after
 * @returns {string[]}
 */
export function windows(text, pattern, after) {
  const lines = text.split('\n');
  /** @type {Set<number>} */
  const picked = new Set();
  lines.forEach((line, index) => {
    if (!pattern.test(line)) return;
    for (let i = index; i <= Math.min(index + after, lines.length - 1); i++) picked.add(i);
  });
  return [...picked].sort((a, b) => a - b).map((index) => lines[index] ?? '');
}

/**
 * @param {readonly string[]} lines
 * @param {RegExp} pattern
 */
export function count(lines, pattern) {
  return lines.filter((line) => pattern.test(line)).length;
}

/** @param {string} text */
export function documents(text) {
  return text.split('\n---\n');
}

/** @param {string} text */
const lines = (text) => text.split('\n');

/**
 * @param {string} text
 * @param {string} name
 * @param {RegExp} value
 * @param {number} [after]
 */
const near = (text, name, value, after = 1) =>
  windows(text, new RegExp(`name: ${name}`), after).some((line) => value.test(line));

/**
 * @param {string} text
 * @param {string} name
 * @param {RegExp} value
 */
const everyApiPod = (text, name, value) =>
  count(windows(text, new RegExp(`name: ${name}`), 1), value) ===
  count(lines(text), /name: AGENT_USERNAMES/);

/** @typedef {[string, () => boolean]} Check */

/**
 * @param {readonly Check[]} checks
 * @returns {string | null}
 */
export function firstFailure(checks) {
  for (const [message, passes] of checks) if (!passes()) return message;
  return null;
}

/**
 * @param {string} rendered
 * @returns {Check[]}
 */
export function defaultChecks(rendered) {
  return [
    [
      'api image is not pinned by digest',
      () => rendered.includes('image: "ghcr.io/nntin/my-home-api@sha256:1111'),
    ],
    [
      'web image is not pinned by digest',
      () => rendered.includes('image: "ghcr.io/nntin/my-home-web@sha256:2222'),
    ],
    ['release hook missing', () => rendered.includes('helm.sh/hook: pre-install,pre-upgrade')],
    [
      'production hook must run the release job',
      () => rendered.includes('command: [node, dist/release.js]'),
    ],
    [
      'production must sync only home.json',
      () => near(rendered, 'HOME_FILES', /value: "home\.json"$/),
    ],
    ['reset allowed by default', () => !rendered.includes('ALLOW_DATABASE_RESET')],
    ['production resets public', () => !rendered.includes('RESET_PUBLIC')],
    ['api migrates on start', () => near(rendered, 'MIGRATE_ON_START', /"false"/)],
    ['agent usernames not rendered', () => near(rendered, 'AGENT_USERNAMES', /"nntin-bot"/)],
    [
      'the api must admit only the groups of the edge',
      () =>
        everyApiPod(rendered, 'API_REQUIRED_GROUPS', /value: "authentik Admins,my-home-users"$/),
    ],
    [
      'api liveness must use /api/health/live',
      () =>
        windows(rendered, /livenessProbe:/, 1).some((line) => line.includes('/api/health/live')),
    ],
    [
      'api readiness must use /api/health',
      () =>
        windows(rendered, /readinessProbe:/, 1).some((line) => line.includes('path: /api/health,')),
    ],
    [
      'the Android principal header is not the username by default',
      () => near(rendered, 'ANDROID_PRINCIPAL_HEADER', /value: "username"/),
    ],
    [
      'an api pod must start without the Android context key',
      () =>
        count(windows(rendered, /name: ANDROID_CONTEXT_SIGNING_KEY/, 5), /optional: true/) ===
        count(lines(rendered), /name: AGENT_USERNAMES/),
    ],
    [
      'the Android context key is written into the chart',
      () => !near(rendered, 'ANDROID_CONTEXT_SIGNING_KEY', /value:/, 2),
    ],
    [
      'a chart without an environment sets MCP',
      () =>
        !/name: (MCP_ENABLED|MCP_APP_ENABLED|AGENT_HQ_LIVE|WEB_URL|PUBLIC_ORIGIN|ENVIRONMENT_NAME|RENDER_URL|MASKS_URL)/.test(
          rendered,
        ),
    ],
    [
      'a chart without an environment runs the render or the masks service',
      () => !/my-home-(render|masks)/.test(rendered),
    ],
  ];
}

/** @type {Record<string, string>} */
export const ORIGINS = {
  staging: 'https://home-staging.nntin.xyz',
  production: 'https://home.nntin.xyz',
};

/** @type {Record<string, boolean>} */
export const AGENT_HQ_LIVE = { staging: true, production: false };

/** @typedef {{ name: string, digest: string, env: string, port: number }} Internal */

/** @type {Record<'render' | 'masks', Internal>} */
export const INTERNAL = {
  render: { name: 'render', digest: '3333', env: 'RENDER_URL', port: 3100 },
  masks: { name: 'masks', digest: '5555', env: 'MASKS_URL', port: 3200 },
};

/** @param {string} policy */
const selected = (policy) => policy.split('podSelector:')[1]?.split('policyTypes:')[0] ?? '';

/**
 * @param {string} environment
 * @param {string} stamped
 * @param {Internal} service
 * @returns {Check[]}
 */
export function internalChecks(environment, stamped, { name, digest, env, port }) {
  const component = new RegExp(`app\\.kubernetes\\.io/component: ${name}\\b`);
  const policies = documents(stamped).filter(
    (document) => /^kind: NetworkPolicy$/m.test(document) && component.test(selected(document)),
  );
  const policy = policies.join('\n');
  const allowed = policy.split('ingress:')[1] ?? '';
  const pod = documents(stamped)
    .filter(
      (document) =>
        document.includes(`name: my-home-${name}\n`) && document.includes('kind: Deployment'),
    )
    .join('\n');
  return [
    [
      `${environment}: ${name} image is not pinned by digest`,
      () => stamped.includes(`image: "ghcr.io/nntin/my-home-${name}@sha256:${digest}`),
    ],
    [
      `${environment}: every api pod must know the ${name} service`,
      () => everyApiPod(stamped, env, new RegExp(`value: "http://my-home-${name}:${port}"`)),
    ],
    [
      `${environment}: the ${name} service needs one network policy that selects its pod`,
      () => policies.length === 1,
    ],
    [
      `${environment}: the network policy of ${name} must hold both directions`,
      () => policy.includes('policyTypes: [Ingress, Egress]'),
    ],
    [
      `${environment}: only the api may reach the ${name} pod`,
      () =>
        count(lines(allowed), /- from:/) === 1 &&
        count(lines(allowed), /podSelector:/) === 1 &&
        /app\.kubernetes\.io\/component: api\b/.test(allowed),
    ],
    [`${environment}: the ${name} pod must have no way out`, () => policy.includes('egress: []')],
    [
      `${environment}: the ${name} pod must be replaced, not doubled, while it rolls`,
      () => pod.includes('rollingUpdate: {maxSurge: 0, maxUnavailable: 1}'),
    ],
  ];
}

/**
 * @param {string} environment
 * @param {string} stamped
 * @returns {Check[]}
 */
export function masksOffChecks(environment, stamped) {
  return [
    [
      `${environment}: the masks service runs although it is off by default`,
      () => !/my-home-masks|MASKS_URL/.test(stamped),
    ],
  ];
}

/**
 * @param {string} environment
 * @param {string} stamped
 * @returns {Check[]}
 */
export function environmentChecks(environment, stamped) {
  const origin = ORIGINS[environment] ?? '';
  return [
    [
      `${environment}: every api pod must state its environment`,
      () => everyApiPod(stamped, 'ENVIRONMENT_NAME', new RegExp(`value: "${environment}"`)),
    ],
    [
      `${environment}: public origin is not ${origin}`,
      () => everyApiPod(stamped, 'PUBLIC_ORIGIN', new RegExp(`value: "${origin}"`)),
    ],
    [
      `${environment}: MCP_ENABLED is not true`,
      () => everyApiPod(stamped, 'MCP_ENABLED', /value: "true"/),
    ],
    [
      `${environment}: MCP_APP_ENABLED is not true`,
      () => everyApiPod(stamped, 'MCP_APP_ENABLED', /value: "true"/),
    ],
    [
      `${environment}: AGENT_HQ_LIVE is not ${AGENT_HQ_LIVE[environment] ?? false}`,
      () =>
        everyApiPod(
          stamped,
          'AGENT_HQ_LIVE',
          new RegExp(`value: "${AGENT_HQ_LIVE[environment] ?? false}"`),
        ),
    ],
    [
      `${environment}: WEB_URL is not the web service`,
      () => everyApiPod(stamped, 'WEB_URL', /value: "http:\/\/my-home-web:8080"/),
    ],
    [
      `${environment}: chart renders infrastructure kinds`,
      () => !/kind: (Namespace|HTTPRoute|Ingress)$/m.test(stamped),
    ],
    ...internalChecks(environment, stamped, INTERNAL.render),
  ];
}

/** @param {string} chartYaml */
export function chartVersion(chartYaml) {
  const line = lines(chartYaml).find((entry) => entry.trim().split(/\s+/)[0] === 'version:');
  return (line?.trim().split(/\s+/)[1] ?? '').replace(/"/g, '');
}

/** @param {string} version */
const statedAs = (version) => new RegExp(`value: "${version.replace(/[.+]/g, '\\$&')}"`);

/** @param {string} document @param {RegExp} stated */
const releasesOf = (document, stated) => count(windows(document, /name: APP_RELEASE/, 1), stated);

/**
 * @param {string} rendered
 * @param {string} version
 * @returns {Check[]}
 */
export function releaseChecks(rendered, version) {
  const stated = statedAs(version);
  return [
    [
      'every pod that states the commit must state the chart version as APP_RELEASE',
      () =>
        documents(rendered).every(
          (document) =>
            releasesOf(document, stated) === count(lines(document), /name: APP_RELEASE/) &&
            releasesOf(document, stated) >= count(lines(document), /name: APP_COMMIT/),
        ),
    ],
  ];
}

/**
 * @param {string} environment
 * @param {string} stamped
 * @param {string} version
 * @returns {Check[]}
 */
export function renderReleaseChecks(environment, stamped, version) {
  const render = documents(stamped).filter(
    (document) =>
      document.includes('name: my-home-render\n') && document.includes('kind: Deployment'),
  );
  return [
    [
      `${environment}: the render pod must state the chart version as APP_RELEASE: the deploy waits for the render service of the release`,
      () => render.length === 1 && render.every((d) => releasesOf(d, statedAs(version)) === 1),
    ],
  ];
}

/**
 * @param {string} staging
 * @param {string} rendered
 * @returns {Check[]}
 */
export function stagingChecks(staging, rendered) {
  return [
    [
      'staging hook must run the release job',
      () => staging.includes('command: [node, dist/release.js]'),
    ],
    ['staging reset not allowed', () => near(staging, 'ALLOW_DATABASE_RESET', /"true"/)],
    ['staging does not reset public', () => near(staging, 'RESET_PUBLIC', /"true"/)],
    ['staging must sync only home.json', () => near(staging, 'HOME_FILES', /value: "home\.json"$/)],
    ['staging must purge mock-home', () => near(staging, 'PURGE_HOMES', /value: "mock-home"$/)],
    ['production purges a home', () => !rendered.includes('PURGE_HOMES')],
  ];
}

/**
 * @param {string} custom
 * @param {string} rendered
 * @returns {Check[]}
 */
export function customChecks(custom, rendered) {
  return [
    ['homes.files not rendered', () => near(custom, 'HOME_FILES', /value: "other-home\.json"$/)],
    [
      'chart renders infrastructure kinds',
      () => !/kind: (NetworkPolicy|Namespace|HTTPRoute|Ingress)/.test(rendered),
    ],
  ];
}

/**
 * @param {string} served
 * @returns {Check[]}
 */
export function distributionChecks(served) {
  return [
    [
      'distribution image is not pinned by digest',
      () => served.includes('image: "ghcr.io/nntin/my-home-android-distribution@sha256:4444'),
    ],
    [
      'distribution does not state its environment',
      () => served.includes('my-home/environment: "staging"'),
    ],
    [
      'distribution root filesystem is writable',
      () => served.includes('readOnlyRootFilesystem: true'),
    ],
  ];
}

/**
 * @param {string} served
 * @returns {Check[]}
 */
export function distributionKindChecks(served) {
  return [
    [
      'distribution chart renders infrastructure kinds',
      () => !/kind: (Namespace|HTTPRoute|Ingress|Secret)$/m.test(served),
    ],
  ];
}

/** @param {string} text @param {string} kind */
const ofKind = (text, kind) =>
  documents(text).filter((document) => new RegExp(`^kind: ${kind}$`, 'm').test(document));

/**
 * @param {string} environment
 * @param {string} stamped
 * @returns {Check[]}
 */
export function backupJobsChecks(environment, stamped) {
  const on = environment !== 'production' && AGENT_HQ_LIVE[environment] === true;
  const api = documents(stamped).filter(
    (document) => document.includes('name: my-home-api\n') && /^kind: Deployment$/m.test(document),
  );
  const mounted = count(lines(stamped), /automountServiceAccountToken: true/);
  if (!on)
    return [
      [
        `${environment}: the chart gives a pod access to the Kubernetes API`,
        () =>
          !/^kind: (ServiceAccount|Role|RoleBinding|ClusterRole|ClusterRoleBinding)$/m.test(
            stamped,
          ) &&
          mounted === 0 &&
          !/serviceAccountName:/.test(stamped),
      ],
      [`${environment}: the api reads the backup Jobs`, () => !/name: BACKUP_JOBS/.test(stamped)],
    ];
  const roles = ofKind(stamped, 'Role');
  const bindings = ofKind(stamped, 'RoleBinding');
  const rules = (roles[0] ?? '').split('rules:')[1] ?? '';
  return [
    [
      `${environment}: the api must read the backup Jobs`,
      () =>
        api.length === 1 &&
        api.every((d) => near(d, 'BACKUP_JOBS', /value: "true"/)) &&
        count(lines(stamped), /name: BACKUP_JOBS/) === 1,
    ],
    [
      `${environment}: only the api pod may mount a ServiceAccount token, its own`,
      () =>
        mounted === 1 &&
        api.every(
          (d) =>
            d.includes('serviceAccountName: my-home-api\n') &&
            d.includes('automountServiceAccountToken: true'),
        ) &&
        count(lines(stamped), /serviceAccountName:/) === 1,
    ],
    [
      `${environment}: the api's ServiceAccount must not mount its token everywhere`,
      () =>
        ofKind(stamped, 'ServiceAccount').length === 1 &&
        ofKind(stamped, 'ServiceAccount').every(
          (d) =>
            d.includes('name: my-home-api\n') && d.includes('automountServiceAccountToken: false'),
        ),
    ],
    [
      `${environment}: the backup Role may only get and list batch Jobs in the namespace`,
      () =>
        roles.length === 1 &&
        !/^kind: (ClusterRole|ClusterRoleBinding)$/m.test(stamped) &&
        count(lines(rules), /^\s*- /) === 1 &&
        rules.includes('apiGroups: [batch]') &&
        rules.includes('resources: [jobs]') &&
        rules.includes('verbs: [get, list]') &&
        !/resourceNames|\*/.test(rules),
    ],
    [
      `${environment}: the backup Role must be bound to the api's ServiceAccount only`,
      () =>
        bindings.length === 1 &&
        bindings.every(
          (d) =>
            count(lines(d.split('subjects:')[1] ?? ''), /- kind:/) === 1 &&
            d.includes('kind: ServiceAccount\n    name: my-home-api\n') &&
            d.includes('kind: Role\n  name: my-home-backup-jobs-reader'),
        ),
    ],
  ];
}
