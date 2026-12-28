import { readFile } from 'node:fs/promises';
import { request as httpsRequest, type RequestOptions } from 'node:https';
import path from 'node:path';
import { backupStatus, KubeJobList, type LiveStatusObservation } from '@my-home/shared/live';
import type { LiveClock } from './clock';

export const SERVICE_ACCOUNT_DIR = '/var/run/secrets/kubernetes.io/serviceaccount';
export const BACKUP_READ_EVERY_MS = 5 * 60_000;
const ANSWER_WITHIN_MS = 10_000;
const MAX_ANSWER_BYTES = 4 * 1024 * 1024;

export interface KubeAnswer {
  readonly status: number;
  readonly body: string;
}

export interface KubeApi {
  readonly namespace: string;
  readonly get: (apiPath: string) => Promise<KubeAnswer>;
}

export interface KubeResponse {
  readonly statusCode?: number | undefined;
  on(event: 'data', listener: (chunk: Buffer) => void): unknown;
  on(event: 'end', listener: () => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

export interface KubeRequest {
  on(event: 'timeout', listener: () => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  destroy(error?: Error): unknown;
  end(): unknown;
}

export type Request = (
  options: RequestOptions,
  answered: (res: KubeResponse) => void,
) => KubeRequest;

export interface InCluster {
  readonly env?: NodeJS.ProcessEnv;
  readonly dir?: string;
  readonly request?: Request;
}

function getter(
  request: Request,
  {
    host,
    port,
    ca,
    token,
  }: { host: string; port: number; ca: string; token: () => Promise<string> },
) {
  return async (apiPath: string): Promise<KubeAnswer> => {
    const bearer = await token();
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host,
          port,
          path: apiPath,
          method: 'GET',
          ca,
          headers: { authorization: `Bearer ${bearer}`, accept: 'application/json' },
          timeout: ANSWER_WITHIN_MS,
        },
        (res) => {
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > MAX_ANSWER_BYTES) {
              req.destroy(
                new Error(`the Kubernetes API answered more than ${MAX_ANSWER_BYTES} bytes`),
              );
              return;
            }
            chunks.push(chunk);
          });
          res.on('end', () =>
            resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }),
          );
          res.on('error', reject);
        },
      );
      req.on('timeout', () =>
        req.destroy(new Error(`the Kubernetes API gave no answer within ${ANSWER_WITHIN_MS} ms`)),
      );
      req.on('error', reject);
      req.end();
    });
  };
}

export async function inCluster({
  env = process.env,
  dir = SERVICE_ACCOUNT_DIR,
  request = httpsRequest,
}: InCluster = {}): Promise<KubeApi> {
  const host = env.KUBERNETES_SERVICE_HOST;
  if (!host) throw new Error('not in a cluster: KUBERNETES_SERVICE_HOST is unset');
  const port = Number(env.KUBERNETES_SERVICE_PORT ?? '443');
  const [ca, namespace] = await Promise.all([
    readFile(path.join(dir, 'ca.crt'), 'utf8'),
    readFile(path.join(dir, 'namespace'), 'utf8'),
  ]);
  const token = async () => (await readFile(path.join(dir, 'token'), 'utf8')).trim();
  return { namespace: namespace.trim(), get: getter(request, { host, port, ca, token }) };
}

export async function readBackups(kube: KubeApi): Promise<LiveStatusObservation | undefined> {
  const answer = await kube.get(
    `/apis/batch/v1/namespaces/${encodeURIComponent(kube.namespace)}/jobs`,
  );
  if (answer.status !== 200)
    throw new Error(`the Kubernetes API answered ${answer.status} to the list of Jobs`);
  return backupStatus(KubeJobList.parse(JSON.parse(answer.body)).items);
}

export interface BackupWatch {
  readonly kube: () => Promise<KubeApi>;
  readonly publish: (observed: LiveStatusObservation) => void;
  readonly failed?: (error: unknown) => void;
  readonly everyMs?: number;
}

export function watchBackups(
  clock: LiveClock,
  { kube, publish, failed, everyMs = BACKUP_READ_EVERY_MS }: BackupWatch,
): () => void {
  let stopped = false;
  let next = () => {};
  let api: Promise<KubeApi> | undefined;
  const connected = () =>
    (api ??= kube().catch((error: unknown) => {
      api = undefined;
      throw error;
    }));

  const once = async () => {
    const observed = await readBackups(await connected());
    if (observed && !stopped) publish(observed);
  };

  const tick = () => {
    void once()
      .catch((error: unknown) => failed?.(error))
      .then(() => {
        if (!stopped) next = clock.after(everyMs, tick);
      });
  };
  tick();

  return () => {
    stopped = true;
    next();
  };
}
