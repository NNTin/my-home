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
  lastActivityAt: z.string().nullish(),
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
  readonly idleMs: number | null;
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

export const AO_TIMEOUT_MS = 10_000;

function within<T>(ms: number, what: string, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what}: no answer within ${ms / 1000} s`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

async function aoJson<T>(
  deps: ReadDeps,
  args: readonly string[],
  schema: z.ZodType<T>,
): Promise<T> {
  const what = `ao ${args.slice(0, 2).join(' ')}`;
  const answer = await within(
    deps.timeoutMs ?? AO_TIMEOUT_MS,
    what,
    capture(deps.tool, 'ao', args),
  );
  if ('missing' in answer) throw new Error('ao is not installed here: run it beside Orchestrator');
  if (answer.code !== 0) throw new Error(`${what}: exit ${answer.code}`);
  return parseOutput(what, answer.stdout, schema);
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
  readonly timeoutMs?: number;
  readonly now?: () => number;
}

const idleFor = (at: string | null | undefined, now: number): number | null => {
  const last = at ? Date.parse(at) : Number.NaN;
  return Number.isFinite(last) ? Math.max(0, now - last) : null;
};

export async function readSessions(deps: ReadDeps, project: string): Promise<Observed[]> {
  const listed = await aoJson(
    deps,
    ['session', 'ls', '--all', '--project', project, '--json'],
    AoSessions,
  );
  const heavy = deps.heavy();
  const now = (deps.now ?? Date.now)();
  const sessions = listed.data.filter((session) => session.projectId === project);
  return Promise.all(
    sessions.map(async (session): Promise<Observed> => {
      const prs = session.prs ?? [];
      const reviewed =
        !session.isTerminated && prs.length > 0
          ? reviewRunning(await aoJson(deps, ['review', 'ls', session.id, '--json'], AoReviews))
          : false;
      return {
        id: session.id,
        role: session.role === 'orchestrator' ? 'orchestrator' : 'worker',
        status: session.status,
        activity: session.activity,
        terminated: session.isTerminated,
        ciPending: prs.some(({ ci }) => ci === 'pending'),
        reviewed,
        heavy: heavy.has(session.id),
        idleMs: idleFor(session.lastActivityAt, now),
      };
    }),
  );
}
