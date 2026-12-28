import { has, last, parseOptions } from '../args';
import { type GhRunner, ghRun } from '../client/gh';
import { runTool, type Tool } from '../client/tool';
import { parseEnvironment } from '../environment';
import { type Command, UsageError } from '../exit';
import { redact } from '../redact';
import { publish, type Read, readBackups, readCi, summary } from '../status/publish';
import { type Connect, connector } from './context';

const USAGE = `status-publisher.sh staging [--once] [--every SECONDS] [--home ID] [--namespace NAME]

The status publisher of the attic (docs/live.md § Service status): reads develop's latest CI run with gh and
the nightly backup's Jobs (CronJob postgres-backup) with kubectl, and writes their states with
PUT /api/homes/<home>/live/status under the agents' sign-in: the automation board's nodes, one per job of
develop.yml in order, and the backup shelf's boxes. Only states and the time of the observation leave this machine,
never a log, a URL or a secret. Without kubectl the backups are left out and the shelf goes grey after 26 h.

  --once            one round, then exit (0 when every source was written or skipped, 1 otherwise)
  --every SECONDS   time between rounds (default 60)
  --home ID         the home (default: the first one)
  --namespace NAME  the environment's backup namespace (default my-home-staging)

Staging only: production keeps AGENT_HQ_LIVE off.`;

const OPTIONS = { once: 'flag', every: 'value', home: 'value', namespace: 'value' } as const;

export interface PublisherDeps {
  readonly connect: Connect;
  readonly gh: GhRunner;
  readonly tool: Tool;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => string;
}

const processDeps = (): PublisherDeps => ({
  connect: connector(),
  gh: ghRun,
  tool: runTool,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => new Date().toISOString(),
});

export function statusPublisher(deps: PublisherDeps = processDeps()): Command {
  return {
    name: 'status-publisher.sh',
    usage: USAGE,
    async main(args, io) {
      const parsed = parseOptions(args, OPTIONS);
      const site = parseEnvironment(parsed.positionals[0], ['staging']);
      const every = Number(last(parsed, 'every') ?? '60');
      if (!Number.isFinite(every) || every < 10)
        throw new UsageError('--every is 10 seconds or more');
      const namespace = last(parsed, 'namespace') ?? 'my-home-staging';
      const api = deps.connect(site);
      const homeId = last(parsed, 'home') ?? (await api.defaultHome());
      const sources: readonly [string, () => Promise<Read>][] = [
        ['ci', () => readCi(deps.gh)],
        ['backups', () => readBackups(deps.tool, namespace)],
      ];

      const round = async () => {
        let failed = false;
        for (const [name, read] of sources) {
          try {
            const got = await read();
            if ('skipped' in got) {
              io.err(`${deps.now()} ${name}: skipped, ${got.skipped}\n`);
              continue;
            }
            await publish(api, homeId, got.write);
            io.out(`${deps.now()} ${summary(got.write)}\n`);
          } catch (error) {
            failed = true;
            io.err(
              `${deps.now()} ${name}: ${redact(error instanceof Error ? error.message : String(error))}\n`,
            );
          }
        }
        return failed;
      };

      if (has(parsed, 'once')) return (await round()) ? 'error' : 'ok';
      for (;;) {
        await round();
        await deps.sleep(every * 1000);
      }
    },
  };
}
