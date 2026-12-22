import { redact } from '../redact';
import type { Shard } from './decide';

export const LINES_PER_CHECK = 20;
export const LINE_LENGTH = 300;
export const CHECKS_SHOWN = 10;

const ESCAPE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, 'g');
const STAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z ?/;
const DATA_URI = /data:[\w.+-]+\/[\w.+-]+;base64,[A-Za-z0-9+/=]*/g;
const LONG_RUN = /[A-Za-z0-9+/=_-]{100,}/g;
const TOLD =
  /^(?:FAIL|FAILED)\b|^staging-checks\.sh: |^##\[error\](?!Process completed with exit code)/;

export interface Told {
  readonly lines: readonly string[];
  readonly more: number;
}

function clean(line: string, secrets: readonly (string | undefined)[]): string {
  const text = redact(line, secrets)
    .replace(DATA_URI, '[data]')
    .replace(LONG_RUN, '[long run]')
    .replace(/^##\[error\]/, 'error: ')
    .replace(/`{3,}/g, "'''");
  return text.length > LINE_LENGTH ? `${text.slice(0, LINE_LENGTH)}…` : text;
}

export function failLines(log: string, secrets: readonly (string | undefined)[]): Told {
  const told = log
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.replace(STAMP, '').replace(ESCAPE, ''))
    .filter((line) => TOLD.test(line))
    .map((line) => clean(line, secrets));
  return {
    lines: told.slice(0, LINES_PER_CHECK),
    more: Math.max(0, told.length - LINES_PER_CHECK),
  };
}

export function notPassed(shards: readonly Shard[]): Shard[] {
  return shards.filter(
    (shard) =>
      shard.conclusion !== null && shard.conclusion !== 'success' && shard.conclusion !== 'skipped',
  );
}

export type JobLog =
  { readonly ok: true; readonly text: string } | { readonly ok: false; readonly why: string };

export interface Explained {
  readonly shard: Shard;
  readonly log: JobLog;
}

function told(item: Explained, secrets: readonly (string | undefined)[]): string[] {
  if (!item.log.ok) return [`its log could not be read (${item.log.why})`];
  const { lines, more } = failLines(item.log.text, secrets);
  if (!lines.length) return ['no FAIL line in its log: read the job'];
  return more ? [...lines, `… and ${more} more`] : [...lines];
}

export function explanation(
  items: readonly Explained[],
  hidden: number,
  secrets: readonly (string | undefined)[],
): { summary: string; log: string } {
  const summary = ['\n#### The checks that did not pass, and what they said\n\n'];
  const log = ['', 'The checks that did not pass, and what they said:'];
  for (const item of items) {
    const { name, conclusion, url } = item.shard;
    const lines = told(item, secrets);
    summary.push(
      `**${name}**: ${conclusion ?? 'not finished'}${url ? ` ([its job](${url}))` : ''}\n\n`,
      '```text\n',
      ...lines.map((line) => `${line}\n`),
      '```\n\n',
    );
    log.push(`${name}: ${conclusion ?? 'not finished'}${url ? `, ${url}` : ''}`);
    log.push(...lines.map((line) => `  ${line}`));
  }
  if (hidden) {
    summary.push(`… and ${hidden} more: see the table.\n`);
    log.push(`… and ${hidden} more`);
  }
  return { summary: summary.join(''), log: `${log.join('\n')}\n` };
}
