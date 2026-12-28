import { HealthResponse, LiveResponse } from '@my-home/shared';
import { z } from 'zod';
import { type GhRunner, ghJson } from '../client/gh';
import { blamesEnvironment, isFailure, parseResponse, type SiteClient } from '../client/site';
import type { Site } from '../environment';
import { CheckError } from '../exit';
import {
  classify,
  describeRun,
  type EnvState,
  type Fresh,
  Jobs,
  line,
  newerNote,
  type Publish,
  publishOf,
  resultOf,
  Run,
  RUN_FIELDS,
  stagingCandidates,
} from './decide';

export interface GithubView {
  readonly loggedIn: () => Promise<boolean>;
  readonly mainHead: () => Promise<string | null>;
  readonly runs: (filters: readonly string[]) => Promise<Run[] | null>;
  readonly publish: (run: Run) => Promise<Publish>;
  readonly pullRequest: (branch: string) => Promise<number | null>;
}

export function githubView(gh: GhRunner, repo: string): GithubView {
  return {
    loggedIn: async () => (await gh(['auth', 'status'])).ok,
    mainHead: async () => {
      const head = await ghJson(
        gh,
        ['api', `repos/${repo}/commits/main`],
        z.object({ sha: z.string() }),
      );
      return head.ok ? head.value.sha : null;
    },
    runs: async (filters) => {
      const runs = await ghJson(
        gh,
        ['run', 'list', '-R', repo, '-w', 'main.yml', '--json', RUN_FIELDS, ...filters],
        z.array(Run),
      );
      return runs.ok ? runs.value : null;
    },
    publish: async (run) => {
      const jobs = await ghJson(
        gh,
        ['run', 'view', String(run.databaseId), '-R', repo, '--json', 'jobs'],
        Jobs,
      );
      return publishOf(jobs.ok ? jobs.value.jobs : []);
    },
    pullRequest: async (branch) => {
      const prs = await ghJson(
        gh,
        [
          'pr',
          'list',
          '-R',
          repo,
          '--head',
          branch,
          '--state',
          'all',
          '-L',
          '1',
          '--json',
          'number',
        ],
        z.array(z.object({ number: z.number() })),
      );
      return prs.ok ? (prs.value[0]?.number ?? null) : null;
    },
  };
}

async function describe(github: GithubView, run: Run): Promise<string> {
  return describeRun(
    run,
    run.event === 'pull_request' ? await github.pullRequest(run.headBranch) : null,
  );
}

export interface Clock {
  readonly now: () => number;
  readonly staleMinutes: number;
}

export async function checkProduction(
  live: string,
  github: GithubView,
  clock: Clock,
): Promise<Fresh> {
  const head = await github.mainHead();
  if (!head) return { state: 'UNKNOWN', message: 'could not read origin/main HEAD' };
  const runs = await github.runs(['-b', 'main', '-e', 'push', '-L', '10']);
  const run = runs?.find((candidate) => candidate.headSha === head) ?? null;
  return classify({
    live,
    expected: head,
    label: `main HEAD ${head.slice(0, 7)}`,
    run,
    publish: run ? await github.publish(run) : null,
    now: clock.now(),
    staleMinutes: clock.staleMinutes,
  });
}

export interface StagingFresh extends Fresh {
  readonly ref: string | null;
}

export async function checkStaging(
  live: string,
  github: GithubView,
  clock: Clock,
): Promise<StagingFresh> {
  const runs = await github.runs(['-L', '40']);
  if (!runs) return { state: 'UNKNOWN', message: 'could not list CI runs', ref: null };
  const candidates = stagingCandidates(runs);
  const running = candidates.find((run) => run.headSha === live);
  const ref = running ? await describe(github, running) : null;
  let newer: string | null = null;
  for (const run of candidates.slice(0, 10)) {
    const publish = await github.publish(run);
    if (publish.state === 'success') {
      const fresh = classify({
        live,
        expected: run.headSha,
        label: `${run.headSha.slice(0, 7)} (${await describe(github, run)})`,
        run,
        publish,
        now: clock.now(),
        staleMinutes: clock.staleMinutes,
      });
      return {
        ...fresh,
        message: newer ? `${fresh.message}; newer: ${newer}` : fresh.message,
        ref,
      };
    }
    newer ??= newerNote(await describe(github, run), publish);
  }
  const message = 'no staging CI run with a published image among the latest runs';
  return { state: 'UNKNOWN', message: newer ? `${message}; newer: ${newer}` : message, ref };
}

export interface Probe {
  readonly lines: string[];
  readonly passed: boolean;
  readonly commit: string | null;
}

function clip(text: string): string {
  return text.slice(0, 200);
}

export async function probe(client: SiteClient): Promise<Probe> {
  const lines: string[] = [];
  let passed = true;
  let commit: string | null = null;

  const live = await client.getPublic('/api/health/live');
  if (isFailure(live)) {
    lines.push(line('live', `FAILED: ${live.message}`));
    passed = false;
  } else {
    const parsed = parseResponse(live, LiveResponse);
    if (live.status === 200 && parsed.ok && parsed.value.commit) {
      commit = parsed.value.commit;
      lines.push(line('live', `ok, commit ${commit}`));
    } else {
      const why = parsed.ok ? 'no commit' : parsed.message;
      lines.push(
        line('live', `FAILED: HTTP ${live.status} ${why}: ${clip(live.body) || 'no response'}`),
      );
      passed = false;
    }
  }

  const health = await client.get('/api/health');
  if (isFailure(health)) {
    if (!blamesEnvironment(health)) throw new CheckError(health.message);
    lines.push(line(health.kind === 'sso' ? 'auth' : 'health', `FAILED: ${health.message}`));
    passed = false;
  } else {
    const parsed = parseResponse(health, HealthResponse);
    if (health.status === 200 && parsed.ok && parsed.value.status === 'ok') {
      lines.push(line('health', `ok (db ${parsed.value.db.status})`));
    } else {
      const why = parsed.ok ? '' : ` ${parsed.message}:`;
      lines.push(line('health', `FAILED: HTTP ${health.status}${why} ${clip(health.body)}`));
      passed = false;
    }
  }

  const web = await client.get('/');
  if (isFailure(web)) {
    if (!blamesEnvironment(web)) throw new CheckError(web.message);
    lines.push(line('web', `FAILED: ${web.message}`));
    passed = false;
  } else if (web.status === 200 && /<html/i.test(web.body)) {
    lines.push(line('web', 'ok (HTTP 200)'));
  } else {
    lines.push(line('web', `FAILED: HTTP ${web.status}`));
    passed = false;
  }
  return { lines, passed, commit };
}

export interface Report {
  readonly site: Site;
  readonly lines: string[];
  readonly state: EnvState;
}

export interface CheckDeps extends Clock {
  readonly client: (site: Site) => SiteClient;
  readonly github: GithubView;
  readonly probes: number;
  readonly intervalSeconds: number;
  readonly sleep: (ms: number) => Promise<void>;
  readonly warn: (message: string) => void;
}

export async function checkEnvironment(
  site: Site,
  deps: CheckDeps,
  loggedIn: boolean,
): Promise<Report> {
  const client = deps.client(site);
  const lines = [`${site.env}  ${site.base}`];
  let result: Probe;
  for (let attempt = 1; ; attempt++) {
    result = await probe(client);
    if (result.passed) {
      lines.push(...result.lines);
      if (attempt > 1) lines.push(line('probes', `passed on attempt ${attempt} of ${deps.probes}`));
      break;
    }
    if (attempt >= deps.probes) {
      lines.push(...result.lines);
      lines.push(
        line(
          'probes',
          `failed ${deps.probes} of ${deps.probes} over ${(deps.probes - 1) * deps.intervalSeconds}s`,
        ),
      );
      break;
    }
    deps.warn(
      `  (probe ${attempt} of ${deps.probes} failed, retrying in ${deps.intervalSeconds}s)`,
    );
    await deps.sleep(deps.intervalSeconds * 1000);
  }

  let fresh: Fresh | null = null;
  if (result.commit && loggedIn) {
    if (site.env === 'production') {
      fresh = await checkProduction(result.commit, deps.github, deps);
    } else {
      const staging = await checkStaging(result.commit, deps.github, deps);
      if (staging.ref) lines.push(line('runs', staging.ref));
      fresh = staging;
    }
    lines.push(line('deploy', `${fresh.state}: ${fresh.message}`));
  } else if (result.commit) {
    lines.push(line('deploy', 'UNKNOWN: gh is not logged in, cannot compare with GitHub'));
  }
  const state = resultOf(result.passed, fresh);
  lines.push(line('result', state));
  return { site, lines, state };
}
