import { copyFileTo, curlThroughSite, UNSUPPORTED_CURL_ARGS } from '../client/curl';
import { type ClientDeps, processDeps, SiteClient } from '../client/site';
import { parseEnvironment } from '../environment';
import { CheckError, type Command, UsageError } from '../exit';

const USAGE = `site-curl.sh <staging|production|preview> <path> [curl args...]

One authenticated request to a my-home environment. Exchanges the nntin-bot GitHub token for a cached site
token, never follows redirects, and on a redirect to auth.nntin.xyz exchanges again and retries once.
Prints the response body to stdout. Exits 0 on 1xx-3xx, 22 on HTTP >= 400 (status on stderr), 1 when the
request could not be made, 2 on usage errors.
Extra args go to curl (-X, -H, -d, --json, ...); -L, -f, -o, -D and -w are not supported.
SITE_CURL_VERBOSE=1 prints the status line to stderr for every response.`;

export function siteCurl(deps: () => ClientDeps = processDeps): Command {
  return {
    name: 'site-curl.sh',
    usage: USAGE,
    async main(args, io) {
      const [envArg, pathArg, ...extra] = args;
      if (pathArg === undefined) throw new UsageError('an environment and a path are needed');
      const unsupported = extra.find((arg) =>
        (UNSUPPORTED_CURL_ARGS as readonly string[]).includes(arg),
      );
      if (unsupported) {
        throw new UsageError(
          `${unsupported} is not supported: the script handles redirects, errors (exit 22 on HTTP >= 400) and output itself`,
        );
      }
      const site = parseEnvironment(envArg, ['staging', 'production', 'preview']);
      const clientDeps = deps();
      const client = new SiteClient(site, clientDeps);
      const pathname = `/${pathArg.replace(/^\//, '')}`;
      const answer = await curlThroughSite(
        client,
        pathname,
        extra,
        clientDeps.settings.requestSeconds,
        (response) => copyFileTo(response.bodyFile, io.stdout),
      );
      if (answer.kind !== 'response') throw new CheckError(answer.message);
      if (process.env.SITE_CURL_VERBOSE === '1') {
        io.err(`HTTP ${answer.status} ${site.base}${pathname}\n`);
      }
      if (answer.status >= 400) {
        io.err(`site-curl.sh: HTTP ${answer.status} from ${site.host}${pathname}\n`);
        return 'http';
      }
      if (answer.status >= 300) {
        io.err(
          `site-curl.sh: HTTP ${answer.status} redirect to ${(answer.location ?? '').split('?')[0]} (not followed)\n`,
        );
      }
      return 'ok';
    },
  };
}
