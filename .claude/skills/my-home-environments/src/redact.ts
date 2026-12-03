const JWT = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const GITHUB_TOKEN = /(gh[opsur]_|github_pat_)[A-Za-z0-9_]+/g;

export function redact(
  text: string,
  secrets: readonly (string | undefined)[] = secretsOf(process.env),
): string {
  let out = text.replace(JWT, '[redacted-jwt]').replace(GITHUB_TOKEN, '[redacted-github-token]');
  for (const secret of secrets) {
    if (secret && secret.length >= 8) out = out.split(secret).join('[redacted]');
  }
  return out;
}

export function secretsOf(env: NodeJS.ProcessEnv): (string | undefined)[] {
  return [env.GH_TOKEN, env.GITHUB_TOKEN, env.SITE_TOKEN];
}
