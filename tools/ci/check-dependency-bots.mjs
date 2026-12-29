import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RENOVATE = 'renovate.json';
export const DEPENDABOT = '.github/dependabot.yml';
export const BASE = 'develop';

export const MANAGER_OF = { npm: 'npm', 'github-actions': 'github-actions', gradle: 'gradle' };

const unquote = (value) => value.trim().replace(/^'(.*)'$|^"(.*)"$/, '$1$2');

export function dependabotUpdates(text) {
  const updates = [];
  let current;
  for (const line of text.split('\n')) {
    const start = /^ {2}- package-ecosystem:\s*(.+?)\s*$/.exec(line);
    if (start) {
      current = { ecosystem: unquote(start[1]), keys: {}, securityGroup: false };
      updates.push(current);
      continue;
    }
    if (!current) continue;
    if (/^\S/.test(line)) current = undefined;
    else {
      const key = /^ {4}([\w-]+):\s*(.*?)\s*$/.exec(line);
      if (key) current.keys[key[1]] = unquote(key[2]);
      if (/^ {8}applies-to:\s*security-updates\s*$/.test(line)) current.securityGroup = true;
    }
  }
  return updates;
}

const list = (value) => (Array.isArray(value) ? value : []);

export function findings({ renovate, dependabot }) {
  const found = [];
  if (renovate.vulnerabilityAlerts?.enabled !== false)
    found.push(
      `${RENOVATE}: vulnerabilityAlerts.enabled is not false: Renovate would open the security pull requests Dependabot opens`,
    );
  if (renovate.osvVulnerabilityAlerts === true)
    found.push(`${RENOVATE}: osvVulnerabilityAlerts is on: Dependabot owns the security updates`);
  if (JSON.stringify(renovate.baseBranchPatterns) !== JSON.stringify([BASE]))
    found.push(`${RENOVATE}: baseBranchPatterns is not ["${BASE}"]: pull requests target ${BASE}`);
  if (renovate.automerge === true)
    found.push(`${RENOVATE}: automerge is on for every update; it belongs on a package rule`);
  for (const [at, rule] of list(renovate.packageRules).entries()) {
    if (rule.automerge !== true) continue;
    const types = list(rule.matchUpdateTypes);
    const depTypes = list(rule.matchDepTypes);
    if (types.length === 0 || types.includes('major'))
      found.push(`${RENOVATE}: packageRules[${at}] automerges a major update`);
    if (depTypes.length === 0 || depTypes.some((type) => type !== 'devDependencies'))
      found.push(`${RENOVATE}: packageRules[${at}] automerges more than devDependencies`);
  }
  const managers = list(renovate.enabledManagers);
  const updates = dependabotUpdates(dependabot);
  if (updates.length === 0) found.push(`${DEPENDABOT}: no update entries`);
  for (const { ecosystem, keys, securityGroup } of updates) {
    const name = `${DEPENDABOT}: ${ecosystem}`;
    if (keys['open-pull-requests-limit'] !== '0')
      found.push(
        `${name} opens version updates (open-pull-requests-limit is not 0): Renovate opens those`,
      );
    if ('target-branch' in keys)
      found.push(
        `${name} has a target-branch: its settings would no longer apply to security updates`,
      );
    if (!securityGroup)
      found.push(`${name} has no group that applies to security-updates: one pull request each`);
    const manager = MANAGER_OF[ecosystem];
    if (!manager) found.push(`${name} is an ecosystem this check does not know`);
    else if (!managers.includes(manager))
      found.push(`${name} has no Renovate manager (${manager}) for its version updates`);
  }
  return found;
}

export const main = ({
  error = console.error,
  log = console.log,
  repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'),
  read = (file) => readFileSync(path.join(repo, file), 'utf8'),
} = {}) => {
  const found = findings({ renovate: JSON.parse(read(RENOVATE)), dependabot: read(DEPENDABOT) });
  for (const line of found) error(line);
  if (found.length) return 1;
  log('dependency bots: Dependabot opens security updates only, Renovate version updates only.');
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
