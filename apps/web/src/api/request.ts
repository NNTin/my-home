import {
  ApiError,
  FailureBody,
  UseConflict,
  meaningOfStatus,
  type RefusedReason,
} from '@my-home/shared';
import { startedEarly } from './early';
import { session, sessionAsked } from './session';

export interface Schema<T> {
  parse(value: unknown): T;
}

export type Failure =
  | { kind: 'offline'; message: string }
  | { kind: 'signed-out'; message: string }
  | { kind: 'conflict'; message: string; conflicts: string[]; currentVersion?: number }
  | { kind: 'gone'; message: string }
  | { kind: 'refused'; message: string; reason: RefusedReason; issues: string[] };

function failureOfResponse(message: string, status: number, body: unknown): Failure {
  const typed = FailureBody.safeParse(body);
  const meaning = typed.success ? typed.data : meaningOfStatus(status);
  if (meaning.kind === 'conflict') {
    const conflict = typed.success ? typed : UseConflict.safeParse(body);
    return conflict.success && 'conflicts' in conflict.data
      ? {
          kind: 'conflict',
          message,
          conflicts: conflict.data.conflicts,
          ...(conflict.data.currentVersion !== undefined && {
            currentVersion: conflict.data.currentVersion,
          }),
        }
      : { kind: 'conflict', message, conflicts: [] };
  }
  if (meaning.kind === 'refused') {
    const described = typed.success ? typed : ApiError.safeParse(body);
    const issues = described.success
      ? (described.data.issues?.map((i) => i.message) ?? [described.data.message])
      : [];
    return { kind: 'refused', message, reason: meaning.reason, issues };
  }
  return { kind: meaning.kind, message };
}

const statuses = new WeakMap<Failure, number>();

export const statusOf = (failure: Failure): number | undefined => statuses.get(failure);

export class ApiRequestError extends Error {
  readonly failure: Failure;

  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
    failure?: Failure,
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.failure = failure ?? failureOfResponse(message, status, body);
    if (status > 0) statuses.set(this.failure, status);
  }
}

export const SIGNED_OUT_MESSAGE = 'the sign-in has expired: sign in again';

const signedOutError = (method: string, url: string) => {
  const message = `${method} ${url} failed: ${SIGNED_OUT_MESSAGE}`;
  return new ApiRequestError(message, 0, undefined, { kind: 'signed-out', message });
};

export const failureIn = (err: unknown): Failure | undefined =>
  err instanceof ApiRequestError ? err.failure : undefined;

export const failureOf = (err: unknown): Failure =>
  err instanceof ApiRequestError
    ? err.failure
    : { kind: 'offline', message: err instanceof Error ? err.message : String(err) };

async function jsonIfItIsOne(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return undefined;
  }
}

type ReadMethod = 'GET' | 'DELETE';
type WriteMethod = 'POST' | 'PUT' | 'PATCH';
type Method = ReadMethod | WriteMethod;

export interface Sent {
  readonly schema: { parse(value: unknown): unknown };
  readonly value: unknown;
}

type BodySchema = Sent['schema'] & {
  readonly '~standard': { readonly types?: { input: unknown } | undefined };
};

type InputOf<S extends BodySchema> = NonNullable<S['~standard']['types']>['input'];

export const sent = <S extends BodySchema>(schema: S, value: InputOf<S>): Sent => ({
  schema,
  value,
});

interface ReadOptions {
  signal?: AbortSignal | undefined;
  headers?: Record<string, string>;
}

interface WriteOptions extends ReadOptions {
  body?: Sent;
  form?: FormData;
  blob?: Blob;
}

export function request<T>(
  method: ReadMethod,
  url: string,
  schema: Schema<T>,
  options?: ReadOptions,
): Promise<T>;
export function request(
  method: ReadMethod,
  url: string,
  schema: undefined,
  options?: ReadOptions,
): Promise<void>;
export function request<T>(
  method: WriteMethod,
  url: string,
  schema: Schema<T>,
  options?: WriteOptions,
): Promise<T>;
export function request(
  method: WriteMethod,
  url: string,
  schema: undefined,
  options?: WriteOptions,
): Promise<void>;
export async function request<T>(
  method: Method,
  url: string,
  schema: Schema<T> | undefined,
  { body, form, blob, signal, headers = {} }: WriteOptions = {},
): Promise<T | void> {
  if (session.signedOut) throw signedOutError(method, url);
  const init: RequestInit = { redirect: 'manual', ...(signal && { signal }) };
  if (method !== 'GET') init.method = method;
  if (Object.keys(headers).length) init.headers = headers;
  if (body) {
    body.schema.parse(body.value);
    init.headers = { ...headers, 'content-type': 'application/json' };
    init.body = JSON.stringify(body.value);
  }
  if (form) init.body = form;
  if (blob) init.body = blob;
  const answered = sessionAsked();
  const plain = method === 'GET' && !init.headers;
  const res = (plain && (await startedEarly(url))) || (await fetch(url, init));
  if (res.type === 'opaqueredirect') {
    answered(false);
    throw signedOutError(method, url);
  }
  answered(true);
  if (!res.ok) {
    const json = await jsonIfItIsOne(res);
    const error = ApiError.safeParse(json);
    throw new ApiRequestError(
      `${method} ${url} failed: ${error.success ? error.data.message : res.status}`,
      res.status,
      json,
    );
  }
  if (schema) return schema.parse(await res.json());
}
