import { z } from 'zod';

export function chartRelease(version: string, pushed: string): string | null {
  const digest = /Digest: sha256:([0-9a-f]{64})/.exec(pushed)?.[1];
  return digest ? `${version}+${digest.slice(0, 12)}` : null;
}

export const ArtifactPages = z.array(
  z.object({ artifacts: z.array(z.object({ name: z.string(), expired: z.boolean() })) }),
);

export function shardArtifacts(
  pages: z.infer<typeof ArtifactPages>,
  revision: string,
  attempt: number,
): { count: number; name: string } {
  const prefix = `visual-diff-${revision}`;
  const shard = new RegExp(
    `^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-shard-[0-9]+-of-[0-9]+$`,
  );
  const count = pages
    .flatMap((page) => page.artifacts)
    .filter((artifact) => !artifact.expired && shard.test(artifact.name)).length;
  return { count, name: attempt <= 1 ? prefix : `${prefix}-attempt-${attempt}` };
}

export const RunJobs = z.object({
  jobs: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      conclusion: z.string().nullable(),
      html_url: z.string().nullable(),
      steps: z.array(z.object({ name: z.string(), conclusion: z.string().nullable() })).optional(),
    }),
  ),
});

export interface Shard {
  readonly id: number;
  readonly name: string;
  readonly conclusion: string | null;
  readonly url: string | null;
}

export function shardsOf(jobs: z.infer<typeof RunJobs>): Shard[] {
  return jobs.jobs
    .map((job) => ({
      id: job.id,
      name: job.name.split(' / ').at(-1) ?? job.name,
      conclusion: job.conclusion,
      url: job.html_url,
    }))
    .filter((job) => job.name.startsWith('staging-checks ('));
}

export function shardTable(shards: readonly Shard[]): string {
  const rows = shards
    .map((shard) => `| ${shard.name} | ${shard.conclusion ?? 'not finished'} |\n`)
    .join('');
  return `${shards.length} jobs:\n\n| Job | Conclusion |\n| --- | --- |\n${rows}`;
}

export interface ResultInputs {
  readonly channel: string;
  readonly publish: string;
  readonly deploy: string;
  readonly checks: string;
  readonly fork: boolean;
  readonly dependabot: boolean;
  readonly tokenSet: boolean;
  readonly docsOnly: boolean;
  readonly docsFiles: string;
  readonly stackNote: string;
  readonly preview: boolean;
  readonly cloudflareSet: boolean;
  readonly pullRequest: boolean;
}

export type Shards =
  { readonly listed: true; readonly shards: readonly Shard[] } | { readonly listed: false };

export interface Result {
  readonly passed: boolean;
  readonly summary: string;
  readonly annotation: string;
}

export function docsOnlyResult(files: string): Result {
  const list = files
    .split('\n')
    .filter((file) => file !== '')
    .map((file) => `- ${file}\n`)
    .join('');
  return {
    passed: true,
    summary: `### browser checks skipped: this pull request changes documentation only\n\nNot deployed, nothing checked. The files:\n\n${list}\n`,
    annotation: '::notice::browser checks skipped: this pull request changes documentation only',
  };
}

export function lowerInStackResult(note: string): Result {
  return {
    passed: true,
    summary: `### browser checks skipped: ${note}\n\nNot deployed, nothing checked here: the top pull request's run checks this change.\n`,
    annotation: `::notice::browser checks skipped: ${note}`,
  };
}

export function pullRequestResult(): Result {
  return {
    passed: true,
    summary:
      "### browser checks skipped: a pull request runs none\n\nNot deployed, nothing checked here: after the merge, develop's run checks it on its preview (docs/ci.md § From develop to main).\n",
    annotation:
      "::notice::browser checks skipped: develop's run checks this pull request after the merge",
  };
}

export function needsShards(inputs: ResultInputs): boolean {
  if (inputs.pullRequest) return false;
  if (inputs.stackNote !== '') return false;
  if (inputs.docsOnly || inputs.fork || inputs.channel === 'main') return false;
  if (inputs.publish !== 'success' || inputs.deploy !== 'success') return false;
  if (!inputs.tokenSet) return false;
  return !(inputs.preview && !inputs.cloudflareSet);
}

function skippedResult(inputs: ResultInputs): Result | null {
  if (inputs.docsOnly) return docsOnlyResult(inputs.docsFiles);
  if (inputs.stackNote !== '') return lowerInStackResult(inputs.stackNote);
  if (inputs.pullRequest && !inputs.fork) return pullRequestResult();
  return null;
}

export function result(inputs: ResultInputs, shards: Shards | null): Result {
  const skipped = skippedResult(inputs);
  if (skipped) return skipped;
  const where = inputs.preview ? 'the preview' : 'staging';
  let table = '';
  const verdict = (passed: boolean, text: string, detail: string, notice = ''): Result => ({
    passed,
    summary: `### Browser checks on ${where}: ${text}\n\n${detail ? `${detail}\n\n` : ''}${table}`,
    annotation: passed ? notice : `::error::browser checks on ${where}: ${text}`,
  });
  if (inputs.fork)
    return verdict(
      true,
      'not run',
      'A pull request from a fork is not deployed, so nothing was checked.',
    );
  if (inputs.channel === 'main') {
    return verdict(
      true,
      'not run',
      "A push to main deploys production and staging; the browser checks ran on develop's preview of this commit.",
    );
  }
  if (inputs.publish !== 'success' || inputs.deploy !== 'success') {
    return verdict(
      false,
      'not run, the deploy did not happen',
      `publish: ${inputs.publish || 'none'}, deploy: ${inputs.deploy || 'none'}.`,
    );
  }
  if (!inputs.tokenSet && inputs.dependabot) {
    return verdict(
      true,
      "skipped, Dependabot's pull requests get no secrets",
      'Nothing was checked: this is no pass.',
      "::notice::Dependabot's pull requests get no secrets: the browser checks were skipped.",
    );
  }
  if (!inputs.tokenSet) {
    return verdict(
      false,
      'FAILED, the secret NNTIN_BOT_TOKEN is not set',
      'Nothing was checked. Set the secret (docs/deployment.md § The secret NNTIN_BOT_TOKEN), then re-run the failed jobs.',
    );
  }
  if (inputs.preview && !inputs.cloudflareSet) {
    return verdict(
      false,
      'FAILED, the secret CLOUDFLARE_API_TOKEN is not set',
      'Nothing was checked: the preview has no public address. Set it (docs/deployment.md § The preview of develop), then re-run the failed jobs.',
    );
  }
  let everyPassed = false;
  if (shards?.listed) {
    table = shardTable(shards.shards);
    everyPassed =
      shards.shards.length > 0 && shards.shards.every((shard) => shard.conclusion === 'success');
  } else {
    table = 'The jobs of this run could not be listed.\n';
  }
  if (inputs.checks !== 'success' || !everyPassed) {
    return verdict(
      false,
      'FAILED',
      `A shard failed, was cancelled or skipped (staging-checks: ${inputs.checks || 'none'}): see the table and that job's summary.`,
    );
  }
  return verdict(true, 'passed', 'Every shard passed.');
}
