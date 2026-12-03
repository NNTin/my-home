import { spawn } from 'node:child_process';
import { constants } from 'node:os';
import { type ClientDeps, isFailure, processDeps, SiteClient } from '../client/site';
import { parseEnvironment } from '../environment';
import { CheckError, type Command, UsageError } from '../exit';

const USAGE = `with-site-token.sh <staging|production|preview> -- <command...>

Runs the command with SITE_TOKEN, SITE_BASE, SITE_HOST and SITE_TOKEN_EXPIRES_AT (unix seconds) in its
environment only. The token is never printed. It is valid for this host only and lives at least
SITE_TOKEN_MIN_TTL seconds (default 600) after start; long jobs should handle the 302 to auth.nntin.xyz.
Exits with the command's own code, 1 when no token could be had, 2 on usage errors.
Example: with-site-token.sh staging -- sh -c 'curl -fsS -H "Authorization: Bearer $SITE_TOKEN" "$SITE_BASE/api/homes"'`;

export type Spawn = (
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
) => Promise<number>;

export const spawnInherit: Spawn = (command, args, env) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, [...args], { stdio: 'inherit', env });
    child.on('error', (error) => reject(new CheckError(`cannot run ${command}: ${error.message}`)));
    child.on('close', (code, signal) =>
      resolve(code ?? 128 + (signal ? (constants.signals[signal] ?? 0) : 0)),
    );
  });

export function withSiteToken(
  deps: () => ClientDeps = processDeps,
  run: Spawn = spawnInherit,
): Command {
  return {
    name: 'with-site-token.sh',
    usage: USAGE,
    async main(args) {
      const [envArg, separator, command, ...rest] = args;
      if (separator !== '--' || command === undefined) {
        throw new UsageError('the command goes after --');
      }
      const site = parseEnvironment(envArg, ['staging', 'production', 'preview']);
      const minSeconds = Number(process.env.SITE_TOKEN_MIN_TTL || 600);
      const token = await new SiteClient(site, deps()).token({ minSeconds });
      if (isFailure(token)) throw new CheckError(token.message);
      const code = await run(command, rest, {
        ...process.env,
        SITE_TOKEN: token.token,
        SITE_BASE: site.base,
        SITE_HOST: site.host,
        SITE_TOKEN_EXPIRES_AT: String(token.expiresAt),
      });
      return { code };
    },
  };
}
