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

export const NOT_RUN_STEP = 'Not run, no time left on the preview for this check';

export interface Shard {
  readonly id: number;
  readonly name: string;
  readonly conclusion: string | null;
  readonly url: string | null;
  readonly notRun?: boolean;
}

export function shardsOf(jobs: z.infer<typeof RunJobs>): Shard[] {
  return jobs.jobs
    .map((job) => ({
      id: job.id,
      name: job.name.split(' / ').at(-1) ?? job.name,
      conclusion: job.conclusion,
      url: job.html_url,
      ...((job.steps ?? []).some(
        (step) => step.name === NOT_RUN_STEP && step.conclusion === 'success',
      ) && { notRun: true }),
    }))
    .filter((job) => job.name.startsWith('staging-checks ('));
}

export function shardTable(shards: readonly Shard[]): string {
  const rows = shards
    .map(
      (shard) =>
        `| ${shard.name} | ${shard.notRun ? 'not run, no runner in time' : (shard.conclusion ?? 'not finished')} |\n`,
    )
    .join('');
  return `${shards.length} jobs:\n\n| Job | Conclusion |\n| --- | --- |\n${rows}`;
}

export interface ResultInputs {
  readonly publish: string;
  readonly deploy: string;
  readonly checks: string;
  readonly tokenSet: boolean;
  readonly preview: boolean;
  readonly cloudflareSet: boolean;
}

export type Shards =
  { readonly listed: true; readonly shards: readonly Shard[] } | { readonly listed: false };

export interface Result {
  readonly passed: boolean;
  readonly summary: string;
  readonly annotation: string;
}

export function needsShards(inputs: ResultInputs): boolean {
  if (inputs.publish !== 'success' || inputs.deploy !== 'success') return false;
  if (!inputs.tokenSet) return false;
  return !(inputs.preview && !inputs.cloudflareSet);
}

export function result(inputs: ResultInputs, shards: Shards | null): Result {
  const where = inputs.preview ? 'the preview' : 'staging';
  let table = '';
  const verdict = (passed: boolean, text: string, detail: string): Result => ({
    passed,
    summary: `### Browser checks on ${where}: ${text}\n\n${detail ? `${detail}\n\n` : ''}${table}`,
    annotation: passed ? '' : `::error::browser checks on ${where}: ${text}`,
  });
  if (inputs.publish !== 'success' || inputs.deploy !== 'success') {
    return verdict(
      false,
      'not run, the deploy did not happen',
      `publish: ${inputs.publish || 'none'}, deploy: ${inputs.deploy || 'none'}.`,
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
  const notRun = shards?.listed ? shards.shards.filter((shard) => shard.notRun) : [];
  if (notRun.length === 0) return verdict(true, 'passed', 'Every shard passed.');
  const names = notRun.map((shard) => shard.name).join(', ');
  const why = `got a runner only when too little of the preview's job was left, so ${notRun.length === 1 ? 'it was' : 'they were'} not run: ${names}. Nothing of the code was found wrong; the next run of develop checks them`;
  if (shards?.listed && notRun.length === shards.shards.length)
    return verdict(false, 'FAILED, no check ran', `Every check ${why}.`);
  return {
    ...verdict(
      true,
      `passed, ${notRun.length} not run`,
      `Every shard that ran passed. ${notRun.length} ${why}.`,
    ),
    annotation: `::warning::browser checks on ${where}: ${notRun.length} not run for want of a runner: ${names}`,
  };
}
