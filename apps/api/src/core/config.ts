import { createPrivateKey, type KeyObject } from 'node:crypto';
import { z } from 'zod';

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  PGLITE_DIR: z.string().default('.data/pglite'),
  MIGRATE_ON_START: z.preprocess(emptyToUndefined, z.stringbool().default(true)),
  SEED_ON_START: z.preprocess(emptyToUndefined, z.stringbool().optional()),
  SEED_FILE: z.preprocess(emptyToUndefined, z.string().optional()),
  APP_COMMIT: z.preprocess(emptyToUndefined, z.string().optional()),
  APP_RELEASE: z.preprocess(emptyToUndefined, z.string().optional()),
  ALLOW_DATABASE_RESET: z.preprocess(emptyToUndefined, z.stringbool().default(false)),
  RESET_PUBLIC: z.preprocess(emptyToUndefined, z.stringbool().default(false)),
  ALLOW_NO_IDENTITY: z.preprocess(emptyToUndefined, z.stringbool().default(false)),
  HOME_FILES: z.preprocess(emptyToUndefined, z.string().optional()),
  PURGE_HOMES: z.preprocess(emptyToUndefined, z.string().optional()),
  PHOTO_MAX_UPLOAD_BYTES: z.preprocess(
    emptyToUndefined,
    z.coerce
      .number()
      .int()
      .positive()
      .default(25 * 1024 * 1024),
  ),
  PHOTO_TRASH_RETENTION_DAYS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().positive().default(30),
  ),
  DIAGNOSTICS_MAX_UPLOAD_BYTES: z.preprocess(
    emptyToUndefined,
    z.coerce
      .number()
      .int()
      .positive()
      .default(30 * 1024 * 1024),
  ),
  DIAGNOSTICS_RETENTION_DAYS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().positive().default(30),
  ),
  DIAGNOSTICS_MOST_RUNS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().positive().default(30),
  ),
  USERDATA_TRASH_RETENTION_DAYS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().positive().default(30),
  ),
  AGENT_USERNAMES: z.preprocess(emptyToUndefined, z.string().default('nntin-bot')),
  API_REQUIRED_GROUPS: z.preprocess(emptyToUndefined, z.string().default('')),
  ANDROID_PRINCIPAL_HEADER: z.preprocess(
    emptyToUndefined,
    z.enum(['username', 'uid']).default('username'),
  ),
  ANDROID_CONTEXT_KEY_ID: z.preprocess(emptyToUndefined, z.string().min(1).max(64).optional()),
  ANDROID_CONTEXT_SIGNING_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  MCP_ENABLED: z.preprocess(emptyToUndefined, z.stringbool().optional()),
  MCP_APP_ENABLED: z.preprocess(emptyToUndefined, z.stringbool().optional()),
  RENDER_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  MASKS_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  WEB_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  PUBLIC_ORIGIN: z.preprocess(emptyToUndefined, z.url().optional()),
  AGENT_HQ_LIVE: z.preprocess(emptyToUndefined, z.stringbool().default(false)),
  BACKUP_JOBS: z.preprocess(emptyToUndefined, z.stringbool().default(false)),
  ENVIRONMENT_NAME: z.preprocess(
    emptyToUndefined,
    z.enum(['development', 'staging', 'production']).default('development'),
  ),
});

export type Config = {
  env: 'development' | 'test' | 'production';
  host: string;
  port: number;
  logLevel: z.infer<typeof EnvSchema>['LOG_LEVEL'];
  databaseUrl: string | undefined;
  pgliteDir: string;
  migrateOnStart: boolean;
  seedOnStart: boolean;
  seedFile: string | undefined;
  commit: string | null;
  release: string | null;
  allowDatabaseReset: boolean;
  identityRequired: boolean;
  resetPublic: boolean;
  homeFiles: string[] | undefined;
  purgeHomes: string[];
  photoMaxUploadBytes: number;
  photoTrashRetentionDays: number;
  userdataTrashRetentionDays: number;
  diagnosticsMaxUploadBytes: number;
  diagnosticsRetentionDays: number;
  diagnosticsMostRuns: number;
  agentUsernames: string[];
  requiredGroups: string[];
  androidPrincipalHeader: 'username' | 'uid';
  androidContextKey: { keyId: string; privateKey: KeyObject } | undefined;
  mcpEnabled: boolean;
  mcpAppEnabled: boolean;
  renderUrl: string | undefined;
  masksUrl: string | undefined;
  webUrl: string | undefined;
  publicOrigin: string;
  environmentName: 'development' | 'staging' | 'production';
  agentHqLive: boolean;
  backupJobs: boolean;
};

const LOCAL_ORIGIN = 'http://localhost:5173';

function publicOrigin(value: string | undefined, mcpEnabled: boolean, production: boolean): string {
  if (value === undefined) {
    if (mcpEnabled && production) {
      throw new Error('Invalid environment:\nPUBLIC_ORIGIN is required when MCP_ENABLED is true');
    }
    return LOCAL_ORIGIN;
  }
  const url = new URL(value);
  if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
    throw new Error('Invalid environment:\nPUBLIC_ORIGIN must be https, or http on localhost');
  }
  return url.origin;
}

function contextKey(
  keyId: string | undefined,
  pem: string | undefined,
): Config['androidContextKey'] {
  if (keyId === undefined && pem === undefined) return undefined;
  if (keyId === undefined || pem === undefined) {
    throw new Error(
      'Invalid environment:\nANDROID_CONTEXT_KEY_ID and ANDROID_CONTEXT_SIGNING_KEY are set together',
    );
  }
  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey(pem);
  } catch {
    throw new Error('Invalid environment:\nANDROID_CONTEXT_SIGNING_KEY is no private key in PEM');
  }
  if (privateKey.asymmetricKeyType !== 'ed25519') {
    throw new Error('Invalid environment:\nANDROID_CONTEXT_SIGNING_KEY must be an Ed25519 key');
  }
  return { keyId, privateKey };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = EnvSchema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
  }
  const e = result.data;
  const mcpEnabled = e.MCP_ENABLED ?? e.NODE_ENV !== 'production';
  if (e.ALLOW_NO_IDENTITY && e.ENVIRONMENT_NAME !== 'development') {
    throw new Error(
      `Invalid environment:\nALLOW_NO_IDENTITY is for a stack without an edge, never ${e.ENVIRONMENT_NAME}`,
    );
  }
  return {
    env: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    databaseUrl: e.DATABASE_URL,
    pgliteDir: e.PGLITE_DIR,
    migrateOnStart: e.MIGRATE_ON_START,
    seedOnStart: e.SEED_ON_START ?? e.NODE_ENV === 'development',
    seedFile: e.SEED_FILE,
    commit: e.APP_COMMIT ?? null,
    release: e.APP_RELEASE ?? null,
    allowDatabaseReset: e.ALLOW_DATABASE_RESET,
    identityRequired: e.NODE_ENV === 'production' && !e.ALLOW_NO_IDENTITY,
    resetPublic: e.RESET_PUBLIC,
    homeFiles: e.HOME_FILES?.split(',')
      .map((file) => file.trim())
      .filter((file) => file !== ''),
    purgeHomes: (e.PURGE_HOMES ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter((id) => id !== ''),
    photoMaxUploadBytes: e.PHOTO_MAX_UPLOAD_BYTES,
    photoTrashRetentionDays: e.PHOTO_TRASH_RETENTION_DAYS,
    userdataTrashRetentionDays: e.USERDATA_TRASH_RETENTION_DAYS,
    diagnosticsMaxUploadBytes: e.DIAGNOSTICS_MAX_UPLOAD_BYTES,
    diagnosticsRetentionDays: e.DIAGNOSTICS_RETENTION_DAYS,
    diagnosticsMostRuns: e.DIAGNOSTICS_MOST_RUNS,
    agentUsernames: e.AGENT_USERNAMES.split(',')
      .map((name) => name.trim())
      .filter((name) => name !== ''),
    requiredGroups: e.API_REQUIRED_GROUPS.split(',')
      .map((group) => group.trim())
      .filter((group) => group !== ''),
    androidPrincipalHeader: e.ANDROID_PRINCIPAL_HEADER,
    androidContextKey: contextKey(e.ANDROID_CONTEXT_KEY_ID, e.ANDROID_CONTEXT_SIGNING_KEY),
    mcpEnabled,
    mcpAppEnabled: mcpEnabled && (e.MCP_APP_ENABLED ?? e.NODE_ENV !== 'production'),
    renderUrl: e.RENDER_URL?.replace(/\/+$/, ''),
    masksUrl: e.MASKS_URL?.replace(/\/+$/, ''),
    webUrl: e.WEB_URL?.replace(/\/+$/, ''),
    publicOrigin: publicOrigin(e.PUBLIC_ORIGIN, mcpEnabled, e.NODE_ENV === 'production'),
    environmentName: e.ENVIRONMENT_NAME,
    agentHqLive: e.AGENT_HQ_LIVE,
    backupJobs: e.AGENT_HQ_LIVE && e.BACKUP_JOBS,
  };
}

export const mcpResource = (config: Pick<Config, 'publicOrigin'>) =>
  `${config.publicOrigin}/api/mcp`;
