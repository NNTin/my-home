import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const USAGE = `chart-upgrade-requests.mjs [--budget cpu=<n>m,memory=<n>Mi | --budget-of <file> <environment>] < rendered manifests

What a chart asks of its namespace while it is upgraded, from the output of helm template on stdin: the
requests of its pods as they run (steady), while the hook Job of the upgrade runs beside them (hook), and
while every Deployment rolls at once (rolling: a Deployment adds maxSurge pods of its own; the default of
25 % is one pod for one replica, and Recreate or maxSurge 0 adds none). The peak is the larger of hook and
rolling. A namespace's ResourceQuota refuses the pods beyond it, and the upgrade then never finishes.
Prints the four sums as JSON. With --budget, exit 1 when the peak is above it, naming each part;
--budget-of takes the budget of one environment from a JSON file ({"staging": {"cpu": "150m", "memory": "512Mi"}}).
Exit 2 on a usage error or a manifest it cannot read: a Deployment or hook Job without requests is one.`;

const CPU = /^"?(\d+(?:\.\d+)?)(m?)"?$/;
const MEMORY = /^"?(\d+)(Mi|Gi)"?$/;

export const cpuOf = (text) => {
  const match = CPU.exec(text);
  if (!match) throw new Error(`"${text}" is no CPU quantity this reads (25m, 0.5, 2)`);
  return match[2] === 'm' ? Number(match[1]) : Number(match[1]) * 1000;
};

export const memoryOf = (text) => {
  const match = MEMORY.exec(text);
  if (!match) throw new Error(`"${text}" is no memory quantity this reads (96Mi, 1Gi)`);
  return Number(match[1]) * (match[2] === 'Gi' ? 1024 : 1);
};

const first = (document, pattern) => pattern.exec(document)?.[1];

const requestsOf = (document, what) => {
  const found = [
    ...document.matchAll(/requests:\s*(?:\{([^}]*)\}|\n((?:[ \t]+(?:cpu|memory):[^\n]*\n?)+))/g),
  ];
  if (found.length === 0) throw new Error(`${what} states no requests`);
  let cpu = 0;
  let memory = 0;
  for (const match of found) {
    const text = match[1] ?? match[2];
    const cpuText = first(text, /cpu:\s*([^,\n}]+)/);
    const memoryText = first(text, /memory:\s*([^,\n}]+)/);
    if (cpuText === undefined || memoryText === undefined)
      throw new Error(`${what} requests no CPU or no memory`);
    cpu += cpuOf(cpuText.trim());
    memory += memoryOf(memoryText.trim());
  }
  return { cpu, memory };
};

const surgeOf = (document, replicas, what) => {
  if (/^\s*type:\s*Recreate\s*$/m.test(document.split(/^\s*template:/m)[0])) return 0;
  const stated = first(document.split(/^\s*template:/m)[0], /maxSurge:\s*"?([^\s,}"]+)"?/);
  const surge = stated ?? '25%';
  if (/^\d+$/.test(surge)) return Number(surge);
  const percent = /^(\d+)%$/.exec(surge);
  if (!percent) throw new Error(`${what} has a maxSurge this cannot read: ${surge}`);
  return Math.ceil((replicas * Number(percent[1])) / 100);
};

export function upgradeRequests(manifests) {
  const steady = { cpu: 0, memory: 0 };
  const surge = { cpu: 0, memory: 0 };
  const hook = { cpu: 0, memory: 0 };
  const parts = [];
  for (const document of manifests.split(/^---\s*$/m)) {
    const kind = first(document, /^kind:\s*(\S+)/m);
    const name = first(document, /^metadata:\s*\n(?:[ \t]+[^\n]*\n)*?[ \t]+name:\s*(\S+)/m);
    const what = `${kind} ${name ?? '(unnamed)'}`;
    if (kind === 'Deployment') {
      const replicas = Number(first(document, /^\s*replicas:\s*(\d+)/m) ?? 1);
      const requests = requestsOf(document, what);
      const more = surgeOf(document, replicas, what);
      steady.cpu += replicas * requests.cpu;
      steady.memory += replicas * requests.memory;
      surge.cpu += more * requests.cpu;
      surge.memory += more * requests.memory;
      parts.push(
        `${what}: ${replicas} × ${requests.cpu}m / ${requests.memory}Mi, ${more} more while it rolls`,
      );
    } else if (kind === 'Job' && /helm\.sh\/hook"?:\s*"?[^\n]*pre-upgrade/.test(document)) {
      const requests = requestsOf(document, what);
      hook.cpu += requests.cpu;
      hook.memory += requests.memory;
      parts.push(`${what}: ${requests.cpu}m / ${requests.memory}Mi before the upgrade`);
    }
  }
  const sum = (a, b) => ({ cpu: a.cpu + b.cpu, memory: a.memory + b.memory });
  const rolling = sum(steady, surge);
  const withHook = sum(steady, hook);
  const peak = {
    cpu: Math.max(rolling.cpu, withHook.cpu),
    memory: Math.max(rolling.memory, withHook.memory),
  };
  return { steady, hook: withHook, rolling, peak, parts };
}

export const budgetOf = (text) => {
  const cpu = first(text, /(?:^|,)cpu=([^,]+)/);
  const memory = first(text, /(?:^|,)memory=([^,]+)/);
  if (cpu === undefined || memory === undefined)
    throw new Error('a budget is cpu=<n>m,memory=<n>Mi');
  return { cpu: cpuOf(cpu), memory: memoryOf(memory) };
};

export function overBudget(requests, budget) {
  const over = [];
  if (requests.peak.cpu > budget.cpu)
    over.push(`${requests.peak.cpu}m CPU, more than the budget of ${budget.cpu}m`);
  if (requests.peak.memory > budget.memory)
    over.push(`${requests.peak.memory}Mi memory, more than the budget of ${budget.memory}Mi`);
  if (over.length === 0) return [];
  return [
    `an upgrade of this chart requests ${over.join(' and ')}: a namespace's quota refuses the pods ` +
      'beyond it and the upgrade never finishes. Lower a request, give a Deployment that may be away ' +
      'for a moment maxSurge 0, or raise the budget together with the quota of the cluster ' +
      '(docs/deployment.md § What an upgrade asks of the namespace).',
    ...requests.parts.map((part) => `  ${part}`),
  ];
}

export const budgetIn = (json, environment) => {
  const stated = JSON.parse(json)[environment];
  if (!stated) throw new Error(`no budget is stated for ${environment}`);
  return { cpu: cpuOf(String(stated.cpu)), memory: memoryOf(String(stated.memory)) };
};

const budgetFor = (args) => {
  if (args.length === 0) return undefined;
  if (args.length === 2 && args[0] === '--budget') return budgetOf(args[1]);
  return budgetIn(readFileSync(args[1], 'utf8'), args[2]);
};

export function main(args, input, io = console) {
  if (args[0] === '--help') {
    io.log(USAGE);
    return 0;
  }
  const known =
    args.length === 0 ||
    (args.length === 2 && args[0] === '--budget') ||
    (args.length === 3 && args[0] === '--budget-of');
  if (!known) {
    io.error(USAGE);
    return 2;
  }
  let requests;
  let budget;
  try {
    requests = upgradeRequests(input);
    budget = budgetFor(args);
  } catch (error) {
    io.error(`chart-upgrade-requests: ${error.message}`);
    return 2;
  }
  const { steady, hook, rolling, peak } = requests;
  io.log(JSON.stringify({ steady, hook, rolling, peak }));
  const problems = budget ? overBudget(requests, budget) : [];
  for (const line of problems) io.error(line);
  return problems.length > 0 ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2), readFileSync(0, 'utf8'));
