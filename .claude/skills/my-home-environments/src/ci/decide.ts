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
      created_at: z.string().nullable().optional(),
      started_at: z.string().nullable().optional(),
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
  readonly queuedSeconds?: number;
}

const queued = (created?: string | null, started?: string | null): number | undefined => {
  const seconds = (Date.parse(started ?? '') - Date.parse(created ?? '')) / 1000;
  return Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : undefined;
};

const notRunOf = (seconds: number | undefined): Pick<Shard, 'notRun' | 'queuedSeconds'> =>
  seconds === undefined ? { notRun: true } : { notRun: true, queuedSeconds: seconds };

export function shardsOf(jobs: z.infer<typeof RunJobs>): Shard[] {
  return jobs.jobs
    .map((job) => ({
      id: job.id,
      name: job.name.split(' / ').at(-1) ?? job.name,
      conclusion: job.conclusion,
      url: job.html_url,
      ...((job.steps ?? []).some(
        (step) => step.name === NOT_RUN_STEP && step.conclusion === 'failure',
      ) && notRunOf(queued(job.created_at, job.started_at))),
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
  const notRun = shards?.listed ? shards.shards.filter((shard) => shard.notRun) : [];
  const ran = shards?.listed ? shards.shards.filter((shard) => !shard.notRun) : [];
  const names = notRun
    .map((shard) => `${shard.name}, ${shard.queuedSeconds ?? '?'} s queued`)
    .join('; ');
  if (notRun.length > 0 && ran.every((shard) => shard.conclusion === 'success')) {
    return {
      ...verdict(
        false,
        `FAILED, ${notRun.length} not run`,
        `Not run: no runner before the preview's time ran out (${names}); not a code failure. ${ran.length === 0 ? 'No shard ran' : 'Every shard that ran passed'}. Re-run the failed jobs: they build the preview again and run these.`,
      ),
      annotation: `::error::browser checks on ${where}: ${notRun.length} not run: no runner before the preview's time ran out (${names}); not a code failure`,
    };
  }
  if (inputs.checks !== 'success' || !everyPassed) {
    return verdict(
      false,
      'FAILED',
      `A shard failed, was cancelled or skipped (staging-checks: ${inputs.checks || 'none'}): see the table and that job's summary.${notRun.length > 0 ? ` Besides, ${notRun.length} not run: no runner before the preview's time ran out (${names}); not a code failure.` : ''}`,
    );
  }
  return verdict(true, 'passed', 'Every shard passed.');
}
