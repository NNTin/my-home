import { CheckError, UsageError } from './exit';

export const ENVIRONMENTS = ['staging', 'production', 'preview'] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

export interface Site {
  readonly env: Environment;
  readonly host: string;
  readonly base: string;
}

const ALIASES: Record<string, Environment> = {
  staging: 'staging',
  stg: 'staging',
  production: 'production',
  prod: 'production',
  preview: 'preview',
};

const HOSTS: Record<Exclude<Environment, 'preview'>, string> = {
  staging: 'home-staging.nntin.xyz',
  production: 'home.nntin.xyz',
};

function choices(supported: readonly Environment[]): string {
  return supported.length > 1
    ? `${supported.slice(0, -1).join(', ')} or ${supported.at(-1)}`
    : supported.join('');
}

export function parseEnvironment(
  arg: string | undefined,
  supported: readonly Environment[],
  vars: NodeJS.ProcessEnv = process.env,
): Site {
  const env = arg === undefined ? undefined : ALIASES[arg];
  if (!env || !supported.includes(env)) {
    throw new UsageError(`unknown environment '${arg ?? ''}' (use ${choices(supported)})`);
  }
  if (env === 'preview') {
    const host = vars.PREVIEW_HOST;
    if (!host) {
      throw new CheckError(
        "the preview is a pull request's own cluster in CI: set PREVIEW_HOST to its host (docs/deployment.md)",
      );
    }
    return { env, host, base: `https://${host}` };
  }
  return { env, host: HOSTS[env], base: `https://${HOSTS[env]}` };
}
