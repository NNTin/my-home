import { readFileSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import { LiveResponse } from '@my-home/shared';
import {
  ArtifactPages,
  chartRelease as releaseOf,
  needsShards,
  result,
  type ResultInputs,
  RunJobs,
  shardArtifacts,
  shardsOf,
  type Shards,
} from '../ci/decide';
import { type GhRunner, ghJson, ghRun } from '../client/gh';
import { publicJson } from '../client/public';
import { type Command, type Io, UsageError } from '../exit';

export interface CiDeps {
  readonly env: NodeJS.ProcessEnv;
  readonly gh: GhRunner;
  readonly fetch: typeof globalThis.fetch;
  readonly sleep: (ms: number) => Promise<void>;
  readonly stdin: () => Promise<string>;
}

export function processCiDeps(): CiDeps {
  return {
    env: process.env,
    gh: ghRun,
    fetch: globalThis.fetch,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    stdin: async () => readFileSync(0, 'utf8'),
  };
}

async function write(file: string | undefined, text: string, io: Io): Promise<void> {
  if (file) await appendFile(file, text);
  else io.out(text);
}

export function chartRelease(deps: () => CiDeps = processCiDeps): Command {
  return {
    name: 'chart-release.sh',
    usage: `chart-release.sh <chart-version>   (the output of \`helm push\` on stdin)

The release an environment reports once Flux has rolled out the chart that \`helm push\` just pushed: the chart version, a
plus and the first 12 hex digits of the chart's digest (0.1.0-staging.595+51c71a2e5d00), which is what Flux appends to
the version and the chart gives the pods as APP_RELEASE. Another push of the same version has another digest, so the
release tells one deploy from the next. Prints the release; exit 1 when the output names no digest, 2 on a usage error.`,
    async main(args, io) {
      const [version, ...rest] = args;
      if (!version || rest.length) throw new UsageError('one chart version is needed');
      const release = releaseOf(version, await deps().stdin());
      if (!release) {
        io.out('::error::helm push printed no chart digest, the release cannot be known\n');
        return 'error';
      }
      io.out(`${release}\n`);
      return 'ok';
    },
  };
}

export function waitForRelease(deps: () => CiDeps = processCiDeps): Command {
  return {
    name: 'wait-for-release.sh',
    usage: `wait-for-release.sh <host> <commit> <release>

Waits until https://<host>/api/health/live (public) states both <commit> and <release>: the full sha the deploy
published and the release of the chart it pushed (chart-release.sh: 0.1.0-<channel>.<run>+<12 digits of the chart's
digest>). The release is what tells a rollout of this deploy from the environment already running the commit: a
rerun, or a pull request closed and opened again, deploys a commit the environment runs, and the commit alone
passes at once while Flux has not rolled anything out yet. Every deploy's chart has its own digest.
Environment: WAIT_TRIES (90) and WAIT_SLEEP (10) seconds between tries.
Exit 0 when both are stated, 1 when not within the tries, 2 on a usage error.`,
    async main(args, io) {
      const [host, commit, release, ...rest] = args;
      if (!host || !commit || !release || rest.length)
        throw new UsageError('a host, a commit and a release are needed');
      const run = deps();
      const tries = Number(run.env.WAIT_TRIES || 90);
      const pause = Number(run.env.WAIT_SLEEP || 10);
      for (let attempt = 1; attempt <= tries; attempt++) {
        const live = await publicJson(run.fetch, `https://${host}/api/health/live`, LiveResponse);
        const runs = live?.commit ?? '';
        const rolled = live?.release ?? '';
        if (runs === commit && rolled === release) {
          io.out(`https://${host} runs ${commit} as release ${release}\n`);
          return 'ok';
        }
        io.out(
          `attempt ${attempt}: https://${host} runs ${runs || 'unknown'} as release ${rolled || 'unknown'}, waiting for ${commit} as release ${release}\n`,
        );
        if (attempt < tries) await run.sleep(pause * 1000);
      }
      io.out(
        `::error::https://${host} did not roll out release ${release} of ${commit} within ${tries * pause} seconds\n`,
      );
      return 'error';
    },
  };
}

export function visualDiffShards(deps: () => CiDeps = processCiDeps): Command {
  return {
    name: 'visual-diff-shards.sh',
    usage: `visual-diff-shards.sh

Whether the job \`staging-checks-result\` of .github/workflows/environment-checks.yml has visual-diff shard artifacts to
merge, and the name of the merged artifact, in the environment:
  RUN_ID, GITHUB_REPOSITORY  the run whose artifacts to list (gh api; GH_TOKEN)
  REVISION                   the commit the shards are named after: visual-diff-<REVISION>-shard-<n>-of-<m>
  RUN_ATTEMPT                the attempt of the run (1 when unset)
Writes to GITHUB_OUTPUT (stdout without it):
  merge=true   when at least one shard artifact exists, false when none does: a rerun of the failed jobs only uploads
               the shards that ran again, and the first attempt deleted the others after merging them
  name=        visual-diff-<REVISION> in the first attempt, visual-diff-<REVISION>-attempt-<n> in a later one, so a
               later merge never meets the artifact the first attempt made
Exit 0 whenever the artifacts could be listed, 1 when they could not.`,
    async main(args, io) {
      if (args.length) throw new UsageError('no arguments: the run is named by the environment');
      const run = deps();
      const revision = run.env.REVISION;
      if (!revision) throw new UsageError('REVISION is the commit the shards are named after');
      const listed = await ghJson(
        run.gh,
        [
          'api',
          `repos/${run.env.GITHUB_REPOSITORY ?? ''}/actions/runs/${run.env.RUN_ID ?? ''}/artifacts?per_page=100`,
          '--paginate',
          '--slurp',
        ],
        ArtifactPages,
      );
      if (!listed.ok) {
        io.out(`::error::the artifacts of run ${run.env.RUN_ID ?? ''} could not be listed\n`);
        return 'error';
      }
      const { count, name } = shardArtifacts(
        listed.value,
        revision,
        Number(run.env.RUN_ATTEMPT || 1),
      );
      io.out(
        count > 0
          ? `${count} visual-diff shard artifacts to merge into ${name}\n`
          : 'no visual-diff shard artifacts in this run: nothing to merge (a rerun of the failed jobs, or no shard uploaded)\n',
      );
      await write(run.env.GITHUB_OUTPUT, `merge=${count > 0}\nname=${name}\n`, io);
      return 'ok';
    },
  };
}

export function inputsOf(env: NodeJS.ProcessEnv): ResultInputs {
  return {
    channel: env.CHANNEL ?? '',
    publish: env.PUBLISH ?? '',
    deploy: env.DEPLOY ?? '',
    checks: env.CHECKS ?? '',
    fork: env.FORK === 'true',
    dependabot: env.DEPENDABOT === 'true',
    tokenSet: env.TOKEN_SET === 'true',
    docsOnly: env.DOCS_ONLY === 'true',
    docsFiles: env.DOCS_FILES ?? '',
    stackNote: env.STACK_NOTE ?? '',
    preview: env.WHERE === 'preview',
    cloudflareSet: env.CLOUDFLARE_SET === 'true',
  };
}

export function stagingChecksResult(deps: () => CiDeps = processCiDeps): Command {
  return {
    name: 'staging-checks-result.sh',
    usage: `staging-checks-result.sh

The one result of a CI run's browser checks (the job \`staging-checks-result\` of
.github/workflows/environment-checks.yml), from the results of the jobs before it, in the environment:
  CHANNEL   publish's channel (staging, main or empty)    PUBLISH, DEPLOY, CHECKS  their jobs' results
  FORK      true for a pull request from a fork             TOKEN_SET  true when NNTIN_BOT_TOKEN is set
  DEPENDABOT true for a pull request Dependabot opened (it gets no secrets)
  DOCS_ONLY true when the pull request changes documentation only (docs-only.sh), DOCS_FILES its files
  STACK_NOTE set for a pull request below the top of its stack (ci.yml's job changes): its browser checks run on
            the top pull request's preview, so this one passes, saying so
  RUN_ID, GITHUB_REPOSITORY  to list the run's staging-checks jobs (gh api; GH_TOKEN)
  WHERE     preview for a pull request, whose checks run on its own cluster (DEPLOY is then the result of the
            job that owns it); staging otherwise. CLOUDFLARE_SET true when the secret CLOUDFLARE_API_TOKEN, which opens the
            preview's tunnel, is set
Writes the verdict, then a table of every staging-checks job (shard) and its conclusion, to
GITHUB_STEP_SUMMARY (stdout without it). Exit 0 when every shard passed, or when there was nothing to check
(a push to main, a fork's or Dependabot's pull request, documentation only, a pull request below the top of its
stack: said so, never as "passed"); 1 when a shard
failed, was cancelled or skipped though staging was deployed, the deploy did not happen, or the token is not set.`,
    async main(args, io) {
      if (args.length) throw new UsageError('no arguments: the results are in the environment');
      const run = deps();
      const inputs = inputsOf(run.env);
      let shards: Shards | null = null;
      if (needsShards(inputs)) {
        const jobs = await ghJson(
          run.gh,
          [
            'api',
            `repos/${run.env.GITHUB_REPOSITORY ?? ''}/actions/runs/${run.env.RUN_ID ?? ''}/jobs?filter=latest&per_page=100`,
          ],
          RunJobs,
        );
        shards = jobs.ok ? { listed: true, shards: shardsOf(jobs.value) } : { listed: false };
      }
      const verdict = result(inputs, shards);
      if (verdict.annotation && verdict.passed) io.out(`${verdict.annotation}\n`);
      await write(run.env.GITHUB_STEP_SUMMARY, verdict.summary, io);
      if (!verdict.passed) io.out(`${verdict.annotation}\n`);
      return verdict.passed ? 'ok' : 'error';
    },
  };
}
