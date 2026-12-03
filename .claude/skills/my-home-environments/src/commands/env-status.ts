import { ghRun } from '../client/gh';
import { processDeps, SiteClient } from '../client/site';
import { checkEnvironment, type CheckDeps, githubView } from '../env-status/check';
import { type Environment, parseEnvironment, type Site } from '../environment';
import { type Command, UsageError } from '../exit';
import { redact } from '../redact';

const USAGE = `env-status.sh [staging|production|all]   (default: all)

Checks each environment: public /api/health/live (deployed commit), authenticated /api/health and /, and
whether the deployed commit has caught up. Expected commit: production = origin/main HEAD; staging = the
newest push to main, v* tag or dispatch whose CI publish job succeeded (a pull request is not deployed there:
its checks run on its own preview).
  OK         runs the expected commit
  DEPLOYING  image published less than STALE_MINUTES (default 60) ago, even if the deploy job failed
  PENDING    image not published yet (CI still running); CI_FAILED: publish failed. CI issues, not BROKEN
  BROKEN     down or unhealthy on every probe (ENV_STATUS_PROBES, default 4, every ENV_STATUS_PROBE_INTERVAL
             seconds, default 40), or the image was published more than STALE_MINUTES ago and the
             environment still runs another commit
Exits 4 when any environment is BROKEN, 0 when none is, 2 on usage errors and 1 when the check could not
run (a refused or missing GitHub token, unexpected gh output, a crash): exit 1 says nothing about an
environment. Prints no tokens.`;

const SUPPORTED: readonly Environment[] = ['staging', 'production'];

function number(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return value && Number.isFinite(parsed) ? parsed : fallback;
}

export function processCheckDeps(env: NodeJS.ProcessEnv = process.env): CheckDeps {
  const client = processDeps(env);
  return {
    client: (site) => new SiteClient(site, client),
    github: githubView(ghRun, env.MY_HOME_REPO || 'NNTin/my-home'),
    probes: number(env.ENV_STATUS_PROBES, 4),
    intervalSeconds: number(env.ENV_STATUS_PROBE_INTERVAL, 40),
    staleMinutes: number(env.STALE_MINUTES, 60),
    now: () => Date.now(),
    sleep: client.sleep,
    warn: client.warn,
  };
}

export function sitesOf(arg: string | undefined): Site[] {
  if (arg === undefined || arg === 'all') {
    return SUPPORTED.map((env) => parseEnvironment(env, SUPPORTED));
  }
  return [parseEnvironment(arg, SUPPORTED)];
}

export function envStatus(deps: () => CheckDeps = processCheckDeps): Command {
  return {
    name: 'env-status.sh',
    usage: USAGE,
    async main(args, io) {
      if (args.length > 1) throw new UsageError('one environment, or all');
      const sites = sitesOf(args[0]);
      const checks = deps();
      const loggedIn = await checks.github.loggedIn();
      const broken: string[] = [];
      for (const site of sites) {
        const report = await checkEnvironment(site, checks, loggedIn);
        io.out(`${redact(report.lines.join('\n'))}\n`);
        if (report.state === 'BROKEN') broken.push(site.env);
      }
      io.out(
        broken.length ? `\nBROKEN: ${broken.join(' ')}\n` : '\nnot broken (see each result line)\n',
      );
      return broken.length ? 'broken' : 'ok';
    },
  };
}
