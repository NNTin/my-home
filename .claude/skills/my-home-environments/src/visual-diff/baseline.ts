import { z } from 'zod';
import type { Manifest } from './views';

export const BASELINE_FILE = '.claude/skills/my-home-environments/scripts/visual-baseline.json';

export const PENDING = 'pending';

export const Baseline = z.object({
  browser: z.string().min(1),
  views: z.record(z.string(), z.union([z.string().regex(/^[0-9a-f]{64}$/), z.literal(PENDING)])),
});
export type Baseline = z.infer<typeof Baseline>;

export const SHOT_AGAINST_SHOT = 'shot against shot';
export const AGAINST_BASELINE = 'against the baseline';

export interface Judged {
  readonly table: string;
  readonly fails: boolean;
  readonly otherBrowser: boolean;
}

const short = (sha: string) => sha.slice(0, 12);

const howToUpdate = (lines: readonly string[]) =>
  `\nAn intended change updates ${BASELINE_FILE} in the same pull request, and its description names each ` +
  'changed view in backticks with the reason (`check` fails otherwise). The lines to set:\n\n```\n' +
  `${lines.join('\n')}\n\`\`\`\n`;

export function judgeBaseline(
  baseline: Baseline,
  shot: Manifest,
  required: readonly string[],
  at = '',
): Judged {
  if (shot.browser !== baseline.browser) {
    const lines = [`"browser": "${shot.browser}",`, ...shot.views.map(viewLine)];
    return {
      table:
        `Baseline: it is for ${baseline.browser}, this shoot ran ${shot.browser}, so no view is judged ` +
        'against it (a new browser renders every view anew; the two shoots are still compared). ' +
        `Update it from this run's shoots: download the artifact and run \`visual-diff.sh baseline <every shard's first/>\`.\n` +
        howToUpdate(lines),
      fails: false,
      otherBrowser: true,
    };
  }
  const rows = ['| View | Against the baseline | Detail |', '| --- | --- | --- |'];
  const changed: string[] = [];
  let fails = false;
  for (const { view, sha256 } of shot.views) {
    const expected = baseline.views[view];
    if (expected === PENDING) {
      rows.push(
        `| ${view} | pending | shot ${short(sha256)}; the bot's baseline pull request sets it |`,
      );
    } else if (expected === sha256) {
      rows.push(`| ${view} | matches | sha256 ${short(sha256)} |`);
    } else if (expected !== undefined) {
      rows.push(`| ${view} | CHANGED | baseline ${short(expected)}, shot ${short(sha256)} |`);
      changed.push(viewLine({ view, sha256 }));
      fails = true;
    } else if (required.includes(view)) {
      rows.push(`| ${view} | NO BASELINE | shot ${short(sha256)} |`);
      changed.push(viewLine({ view, sha256 }));
      fails = true;
    } else {
      rows.push(`| ${view} | not in the baseline | only the nightly shoots it |`);
    }
  }
  const table = `Against the baseline${at && ` at \`${at}\``} (${baseline.browser}):\n\n${rows.join('\n')}\n`;
  return {
    table: changed.length ? table + howToUpdate(changed) : table,
    fails,
    otherBrowser: false,
  };
}

const viewLine = ({ view, sha256 }: { view: string; sha256: string }) => `"${view}": "${sha256}",`;

export function mergedBaseline(
  current: Baseline | null,
  shots: readonly Manifest[],
  order: readonly string[],
): Baseline {
  const [first] = shots;
  if (!first) throw new Error('no shoot to take the baseline from');
  const browsers = new Set(shots.map(({ browser }) => browser));
  if (browsers.size > 1)
    throw new Error(`the shoots ran different browsers: ${[...browsers].join(', ')}`);
  const views: Record<string, string> = {};
  for (const { views: shot } of shots)
    for (const { view, sha256 } of shot) {
      if (!order.includes(view)) continue;
      if (views[view] !== undefined && views[view] !== sha256)
        throw new Error(`${view} has two hashes in these shoots: shoot again`);
      views[view] = sha256;
    }
  const sameBrowser = current?.browser === first.browser;
  const kept = sameBrowser ? current.views : {};
  const merged = { ...kept, ...views };
  const missing = order.filter((view) => merged[view] === undefined);
  if (missing.length)
    throw new Error(
      `${sameBrowser ? 'the baseline would miss' : `a new browser (${first.browser}) needs every view; missing`}: ${missing.join(', ')} (give every shard's first/)`,
    );
  return {
    browser: first.browser,
    views: Object.fromEntries(order.map((view) => [view, merged[view] ?? ''])),
  };
}
