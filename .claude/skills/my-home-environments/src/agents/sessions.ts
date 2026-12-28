import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { parseOutput } from '../client/gh';
import { capture, type Tool } from '../client/tool';

const AoPr = z.object({ ci: z.string().optional() });

export const AoSession = z.object({
  id: z.string().min(1),
  projectId: z.string(),
  role: z.string(),
  status: z.string(),
  activity: z.string(),
  isTerminated: z.boolean(),
  prs: z.array(AoPr).nullish(),
});
export type AoSession = z.infer<typeof AoSession>;

export const AoSessions = z.object({ data: z.array(AoSession) });

export const AoReviews = z.object({
  reviews: z.array(z.object({ latestRun: z.object({ status: z.string() }).nullish() })).nullish(),
});

export interface Observed {
  readonly id: string;
  readonly role: 'orchestrator' | 'worker';
  readonly status: string;
  readonly activity: string;
  readonly terminated: boolean;
  readonly ciPending: boolean;
  readonly reviewed: boolean;
  readonly heavy: boolean;
}

const REVIEW_RUNNING = new Set([
  'queued',
  'pending',
  'starting',
  'started',
  'running',
  'in_progress',
]);

export const reviewRunning = (reviews: z.infer<typeof AoReviews>): boolean =>
  (reviews.reviews ?? []).some(
    ({ latestRun }) => latestRun != null && REVIEW_RUNNING.has(latestRun.status),
  );

async function aoJson<T>(tool: Tool, args: readonly string[], schema: z.ZodType<T>): Promise<T> {
  const answer = await capture(tool, 'ao', args);
  if ('missing' in answer) throw new Error('ao is not installed here: run it beside Orchestrator');
  if (answer.code !== 0) throw new Error(`ao ${args.slice(0, 2).join(' ')}: exit ${answer.code}`);
  return parseOutput(`ao ${args.slice(0, 2).join(' ')}`, answer.stdout, schema);
}

export function heavySessions(proc = '/proc'): Set<string> {
  const held = new Set<string>();
  let pids: string[];
  try {
    pids = readdirSync(proc).filter((name) => /^\d+$/.test(name));
  } catch {
    return held;
  }
  for (const pid of pids) {
    let environ: string;
    try {
      environ = readFileSync(path.join(proc, pid, 'environ'), 'latin1');
    } catch {
      continue;
    }
    const vars = environ.split('\0');
    if (!vars.includes('AO_HEAVY_ACTIVE=1')) continue;
    const session = vars.find((line) => line.startsWith('AO_SESSION_ID='))?.slice(14);
    if (session) held.add(session);
  }
  return held;
}

export interface ReadDeps {
  readonly tool: Tool;
  readonly heavy: () => ReadonlySet<string>;
}

export async function readSessions(deps: ReadDeps, project: string): Promise<Observed[]> {
  const listed = await aoJson(
    deps.tool,
    ['session', 'ls', '--all', '--project', project, '--json'],
    AoSessions,
  );
  const heavy = deps.heavy();
  const observed: Observed[] = [];
  for (const session of listed.data) {
    if (session.projectId !== project) continue;
    const prs = session.prs ?? [];
    const reviewed =
      !session.isTerminated && prs.length > 0
        ? reviewRunning(await aoJson(deps.tool, ['review', 'ls', session.id, '--json'], AoReviews))
        : false;
    observed.push({
      id: session.id,
      role: session.role === 'orchestrator' ? 'orchestrator' : 'worker',
      status: session.status,
      activity: session.activity,
      terminated: session.isTerminated,
      ciPending: prs.some(({ ci }) => ci === 'pending'),
      reviewed,
      heavy: heavy.has(session.id),
    });
  }
  return observed;
}
