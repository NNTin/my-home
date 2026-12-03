import { type ClientDeps, isFailure, processDeps, SiteClient } from '../client/site';
import { type Spawn, spawnInherit } from '../client/tool';
import { parseEnvironment, type Site } from '../environment';
import { CheckError, type Command, UsageError } from '../exit';

const USAGE = `with-site-token.sh <staging|production|preview> -- <command...>

Runs the command with SITE_TOKEN, SITE_BASE, SITE_HOST and SITE_TOKEN_EXPIRES_AT (unix seconds) in its
environment only. The token is never printed. It is valid for this host only and lives at least
SITE_TOKEN_MIN_TTL seconds (default 600) after start; long jobs should handle the 302 to auth.nntin.xyz.
Exits with the command's own code, 1 when no token could be had, 2 on usage errors.
Example: with-site-token.sh staging -- sh -c 'curl -fsS -H "Authorization: Bearer $SITE_TOKEN" "$SITE_BASE/api/homes"'`;

export async function siteTokenEnv(
  site: Site,
  deps: ClientDeps,
  env: NodeJS.ProcessEnv,
): Promise<NodeJS.ProcessEnv> {
  const minSeconds = Number(env.SITE_TOKEN_MIN_TTL || 600);
  const token = await new SiteClient(site, deps).token({ minSeconds });
  if (isFailure(token)) throw new CheckError(token.message);
  return {
    ...env,
    SITE_TOKEN: token.token,
    SITE_BASE: site.base,
    SITE_HOST: site.host,
    SITE_TOKEN_EXPIRES_AT: String(token.expiresAt),
  };
}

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
      const code = await run(command, rest, await siteTokenEnv(site, deps(), process.env));
      return { code };
    },
  };
}
