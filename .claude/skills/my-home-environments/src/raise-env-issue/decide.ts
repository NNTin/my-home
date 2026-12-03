import { z } from 'zod';
import type { Report } from '../env-status/check';

export const LABEL = 'environment';

export type Status =
  | { readonly kind: 'report'; readonly report: Report }
  | { readonly kind: 'failed'; readonly message: string };

export type Decision = 'raise' | 'force' | 'refuse';

export function decide(status: Status, force: boolean): Decision {
  if (status.kind === 'report' && status.report.state === 'BROKEN') return 'raise';
  return force ? 'force' : 'refuse';
}

export function statusText(status: Status): string {
  return status.kind === 'report'
    ? `env-status.sh ${status.report.site.env} (exit ${status.report.state === 'BROKEN' ? 4 : 0}):\n${status.report.lines.join('\n')}`
    : `env-status.sh could not run (exit 1): ${status.message}`;
}

export const Issue = z.object({ number: z.number(), title: z.string(), url: z.string() });
export type Issue = z.infer<typeof Issue>;

export function titlePrefix(env: string): string {
  return `[env] ${env}:`;
}

export function existingIssue(issues: readonly Issue[], env: string): Issue | null {
  const prefix = titlePrefix(env);
  return (
    issues
      .filter((issue) => issue.title.startsWith(prefix))
      .toSorted((a, b) => a.number - b.number)[0] ?? null
  );
}

export interface Body {
  readonly summary: string;
  readonly env: string;
  readonly base: string;
  readonly checkedAt: Date;
  readonly details: string;
  readonly status: string;
}

export function issueBody(body: Body): string {
  const details = body.details ? `${body.details}\n\n${body.status}` : body.status;
  return [
    body.summary,
    '',
    `Environment: ${body.env} (${body.base}), checked ${body.checkedAt.toISOString().replace(/\.\d{3}Z$/, 'Z')}.`,
    '',
    '```text',
    details,
    '```',
    '',
    'Raised by `.claude/skills/my-home-environments/scripts/raise-env-issue.sh`.',
  ].join('\n');
}
