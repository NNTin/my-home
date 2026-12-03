import { Api } from '../client/api';
import { type ClientDeps, processDeps, SiteClient } from '../client/site';
import { type Environment, parseEnvironment, type Site } from '../environment';

export type Connect = (site: Site, headers?: Record<string, string>) => Api;

export function connector(deps: () => ClientDeps = processDeps): Connect {
  let made: ClientDeps | null = null;
  return (site, headers) => {
    made ??= deps();
    return new Api(new SiteClient(site, made), headers);
  };
}

export const READ_WRITE: readonly Environment[] = ['staging', 'production'];

export function siteOf(arg: string | undefined): Site {
  return parseEnvironment(arg, READ_WRITE);
}

export function printJson(out: (text: string) => void, value: unknown): void {
  out(`${JSON.stringify(value, null, 2)}\n`);
}
