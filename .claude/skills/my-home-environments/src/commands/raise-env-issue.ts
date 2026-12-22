import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { type GhRunner, ghJson, ghRun, parseOutput } from '../client/gh';
import { checkEnvironment, type Report } from '../env-status/check';
import { parseEnvironment, type Site } from '../environment';
import { CheckError, type Command, UsageError } from '../exit';
import {
  decide,
  existingIssue,
  Issue,
  issueBody,
  LABEL,
  type Status,
  statusText,
  titlePrefix,
} from '../raise-env-issue/decide';
import { redact } from '../redact';
import { processCheckDeps } from './env-status';

const USAGE = `raise-env-issue.sh [--dry-run] [--force] <staging|production> <summary> [details-file]

Reports a broken environment in NNTin/my-home. Runs the env-status.sh check first and refuses (exit 3)
unless it reports BROKEN. A check that could not run (exit 1 of env-status.sh), a slow or failed deploy
within STALE_MINUTES of publishing, or a CI failure is not an environment issue. --force overrides that for
a human decision. Looks for an open issue labelled 'environment' whose title starts with '[env] <env>:' and
comments there; otherwise creates '[env] <env>: <summary>' (and the label if it is missing). The body is the
summary, the details file and the env-status.sh output, with everything token-shaped redacted. --dry-run
only prints what it would do. Exits 0 when raised (or would be), 3 refused, 1 on errors, 2 on usage errors.`;

export interface RaiseDeps {
  readonly gh: GhRunner;
  readonly repo: string;
  readonly check: (site: Site) => Promise<Report>;
  readonly now: () => Date;
}

export function processRaiseDeps(env: NodeJS.ProcessEnv = process.env): RaiseDeps {
  return {
    gh: ghRun,
    repo: env.MY_HOME_REPO || 'NNTin/my-home',
    check: async (site) => {
      const checks = processCheckDeps(env);
      return checkEnvironment(site, checks, await checks.github.loggedIn());
    },
    now: () => new Date(),
  };
}

async function must(gh: GhRunner, args: readonly string[], input?: string): Promise<string> {
  const result = await gh(args, input);
  if (!result.ok) throw new CheckError(result.message);
  return result.stdout;
}

const LabelNames = z.array(z.object({ name: z.string() }));

function labelsFound(stdout: string): z.infer<typeof LabelNames> {
  const searchFoundNone = stdout.trim() === '';
  return searchFoundNone ? [] : parseOutput('gh label list', stdout, LabelNames);
}

export function raiseEnvIssue(deps: () => RaiseDeps = processRaiseDeps): Command {
  return {
    name: 'raise-env-issue.sh',
    usage: USAGE,
    async main(args, io) {
      let parsed;
      try {
        parsed = parseArgs({
          args: [...args],
          options: { 'dry-run': { type: 'boolean' }, force: { type: 'boolean' } },
          allowPositionals: true,
        });
      } catch (error) {
        throw new UsageError(error instanceof Error ? error.message : String(error));
      }
      const [envArg, summaryArg, detailsFile, ...extra] = parsed.positionals;
      if (!summaryArg || extra.length)
        throw new UsageError('an environment and a summary are needed');
      const dryRun = parsed.values['dry-run'] === true;
      const force = parsed.values.force === true;
      const site = parseEnvironment(envArg, ['staging', 'production']);
      const { gh, repo, check, now } = deps();
      if (!(await gh(['auth', 'status'])).ok) throw new CheckError('gh is not logged in');

      let details = '';
      if (detailsFile) {
        details = await readFile(detailsFile, 'utf8').catch(() => {
          throw new CheckError(`cannot read ${detailsFile}`);
        });
      }

      let status: Status;
      try {
        status = { kind: 'report', report: await check(site) };
      } catch (error) {
        status = {
          kind: 'failed',
          message: error instanceof Error ? error.message : String(error),
        };
      }

      const decision = decide(status, force);
      if (decision === 'refuse') {
        io.err(`${redact(statusText(status))}\n`);
        io.err(
          `raise-env-issue.sh: env-status.sh does not report ${site.env} as BROKEN, so this is not an environment issue (yet); not raising. A human may override with --force.\n`,
        );
        return 'refused';
      }
      if (decision === 'force') {
        io.err(
          `raise-env-issue.sh: env-status.sh does not report ${site.env} as BROKEN; raising anyway (--force)\n`,
        );
      }

      const body = redact(
        issueBody({
          summary: summaryArg,
          env: site.env,
          base: site.base,
          checkedAt: now(),
          details: details.replace(/\n+$/, ''),
          status: statusText(status),
        }),
      );
      const issues = await ghJson(
        gh,
        [
          'issue',
          'list',
          '-R',
          repo,
          '--state',
          'open',
          '--label',
          LABEL,
          '-L',
          '50',
          '--json',
          'number,title,url',
        ],
        z.array(Issue),
      );
      if (!issues.ok) throw new CheckError(issues.message);
      const existing = existingIssue(issues.value, site.env);
      if (existing) {
        if (dryRun) {
          io.out(`dry run: would comment on #${existing.number} (${existing.url}):\n\n${body}\n`);
          return 'ok';
        }
        io.out(
          await must(
            gh,
            ['issue', 'comment', String(existing.number), '-R', repo, '--body-file', '-'],
            body,
          ),
        );
        return 'ok';
      }

      const title = `${titlePrefix(site.env)} ${redact(summaryArg)}`;
      const hasLabel = labelsFound(
        await must(gh, ['label', 'list', '-R', repo, '--search', LABEL, '--json', 'name']),
      ).some((label) => label.name === LABEL);
      if (dryRun) {
        if (!hasLabel) io.out(`dry run: would create label '${LABEL}'\n`);
        io.out(`dry run: would create issue '${title}' with label '${LABEL}':\n\n${body}\n`);
        return 'ok';
      }
      if (!hasLabel) {
        await must(gh, [
          'label',
          'create',
          LABEL,
          '-R',
          repo,
          '--color',
          'd93f0b',
          '--description',
          'A deployed environment is broken or no longer deploys',
        ]);
      }
      io.out(
        await must(
          gh,
          ['issue', 'create', '-R', repo, '--title', title, '--label', LABEL, '--body-file', '-'],
          body,
        ),
      );
      return 'ok';
    },
  };
}
