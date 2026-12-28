import { AgentSpotsResponse } from '@my-home/shared/activity-spots';
import {
  LIVE_LEASE_HEADER,
  LIVE_LIFECYCLE,
  LiveLease,
  LiveLeaseRequest,
  LivePublish,
  LivePublished,
} from '@my-home/shared/live';
import { has, last, parseOptions } from '../args';
import { type LiveWriter, AgentLease } from '../agents/lease';
import { describeShown, NO_PLAN, type Plan, plan } from '../agents/plan';
import { heavySessions, type Observed, readSessions } from '../agents/sessions';
import type { Api } from '../client/api';
import { runTool, type Tool } from '../client/tool';
import { parseEnvironment, type Site } from '../environment';
import { type Command, UsageError } from '../exit';
import { redact } from '../redact';
import { type Connect, connector } from './context';

const USAGE = `agent-publisher.sh staging [--dry-run] [--every SECONDS] [--home ID] [--project ID]

The agent publisher of the Agent HQ (docs/live.md § Agents from Orchestrator): on the machine that runs
Orchestrator it reads the project's sessions with ao every 5 s, maps each to an activity (a worker working
codes, the orchestrator meets, CI of its own pull request is monitored, a heavy job builds, needs input or
stuck waits, idle lounges, done or ended leaves), allocates spots from GET /api/homes/<home>/agent-spots, and
shows them as eight agent entities of one live lease under the agents' sign-in. Only a slot, a role, an
activity and the spot's pose leave this machine, never a session's name, branch, issue, path or a secret.
Ctrl-C deletes the lease, and every figure walks out.

  --dry-run         one round: print what it would show, write nothing
  --every SECONDS   time between two readings of the sessions (default 5)
  --home ID         the home (default: the first one)
  --project ID      Orchestrator's project (default my-home)

Staging only: production keeps AGENT_HQ_LIVE off.`;

const OPTIONS = { 'dry-run': 'flag', every: 'value', home: 'value', project: 'value' } as const;

export interface AgentPublisherDeps {
  readonly connect: Connect;
  readonly tool: Tool;
  readonly heavy: () => ReadonlySet<string>;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
  readonly onStop: (stop: () => void) => void;
}

const processDeps = (): AgentPublisherDeps => ({
  connect: connector(),
  tool: runTool,
  heavy: () => heavySessions(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
  onStop: (stop) => {
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  },
});

export function liveWriter(connect: Connect, site: Site, homeId: string): LiveWriter {
  const home = `/api/homes/${encodeURIComponent(homeId)}/live/leases`;
  const leased = (secret: string): Api => connect(site, { [LIVE_LEASE_HEADER]: secret });
  return {
    async lease(body) {
      const answer = await connect(site).json(LiveLease, 'POST', home, {
        json: LiveLeaseRequest.parse(body),
      });
      return answer.value;
    },
    async publish(leaseId, secret, body) {
      const answer = await leased(secret).json(
        LivePublished,
        'PUT',
        `${home}/${encodeURIComponent(leaseId)}`,
        { json: LivePublish.parse(body) },
      );
      return answer.value;
    },
    async release(leaseId, secret) {
      await leased(secret).remove(`${home}/${encodeURIComponent(leaseId)}`);
    },
  };
}

export function agentPublisher(deps: AgentPublisherDeps = processDeps()): Command {
  return {
    name: 'agent-publisher.sh',
    usage: USAGE,
    async main(args, io) {
      const parsed = parseOptions(args, OPTIONS);
      const site = parseEnvironment(parsed.positionals[0], ['staging']);
      const every = Number(last(parsed, 'every') ?? '5');
      if (!Number.isFinite(every) || every < 1) throw new UsageError('--every is 1 second or more');
      const project = last(parsed, 'project') ?? 'my-home';
      const api = deps.connect(site);
      const homeId = last(parsed, 'home') ?? (await api.defaultHome());
      const spotsPath = `/api/homes/${encodeURIComponent(homeId)}/agent-spots`;
      const say = (text: string) => io.out(`${new Date(deps.now()).toISOString()} ${text}\n`);
      const complain = (what: string, error: unknown) =>
        io.err(
          `${new Date(deps.now()).toISOString()} ${what}: ${redact(error instanceof Error ? error.message : String(error))}\n`,
        );

      let current: Plan = NO_PLAN;
      const round = async () => {
        const sessions: Observed[] = await readSessions(deps, project);
        const spots = (await api.get(AgentSpotsResponse, spotsPath)).value.spots;
        const next = plan(sessions, spots, current);
        const changed = describeShown(next.shown) !== describeShown(current.shown);
        current = next;
        return changed;
      };

      if (has(parsed, 'dry-run')) {
        await round();
        say(describeShown(current.shown));
        return 'ok';
      }

      let stopping = false;
      deps.onStop(() => {
        stopping = true;
      });
      const lease = new AgentLease(liveWriter(deps.connect, site, homeId), deps.now);
      let readAt = Number.NEGATIVE_INFINITY;
      let reading: Promise<void> | undefined;
      const read = () => {
        if (reading || deps.now() - readAt < every * 1000) return;
        readAt = deps.now();
        reading = round()
          .then((changed) => {
            if (changed) say(describeShown(current.shown));
            if (!stopping) lease.show(current.shown);
          })
          .catch((error: unknown) => complain('reading the sessions', error))
          .finally(() => {
            reading = undefined;
          });
      };
      const write = async () => {
        try {
          if ((await lease.sync()) === 'leased') say('took the lease of eight agents');
        } catch (error) {
          complain('writing to the live feed', error);
        }
      };
      read();
      await reading;
      try {
        while (!stopping) {
          read();
          await write();
          if (!stopping) await deps.sleep(LIVE_LIFECYCLE.keepaliveMs);
        }
      } finally {
        await lease.stop().catch((error: unknown) => complain('deleting the lease', error));
      }
      say('deleted the lease');
      return 'ok';
    },
  };
}
