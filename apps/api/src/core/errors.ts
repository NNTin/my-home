import {
  ApiError,
  Conflict,
  CONFLICT_STATUS,
  formatPath,
  Gone,
  GONE_STATUS,
  meaningOfStatus,
  Refused,
  REFUSED_STATUS,
  type FailureBody,
  type RefusedReason,
} from '@my-home/shared';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';

const contextLabel: Record<string, string> = {
  body: 'request body',
  params: 'URL parameters',
  querystring: 'query string',
  headers: 'headers',
};

const pointerToPath = (pointer: string) =>
  formatPath(
    pointer
      .split('/')
      .slice(1)
      .filter((p) => p !== '')
      .map((p) => (/^\d+$/.test(p) ? Number(p) : p)),
  );

type Issues = NonNullable<ApiError['issues']>;

export class HttpProblem extends Error {
  constructor(
    readonly statusCode: number,
    readonly body: FailureBody | (ApiError & { kind?: undefined }),
  ) {
    super(body.message);
  }
}

const REFUSED_NAME: Record<RefusedReason, string> = {
  invalid: 'Bad Request',
  forbidden: 'Forbidden',
  'too-large': 'Payload Too Large',
  unsupported: 'Unsupported Media Type',
  unfit: 'Unprocessable Entity',
  'too-many': 'Too Many Requests',
};

export const conflict = (
  message: string,
  { currentVersion, conflicts = [] }: { currentVersion?: number; conflicts?: string[] } = {},
) =>
  new HttpProblem(CONFLICT_STATUS, {
    statusCode: CONFLICT_STATUS,
    error: 'Conflict',
    message,
    kind: 'conflict',
    ...(currentVersion === undefined ? {} : { currentVersion }),
    conflicts,
  });

export const gone = (message: string) =>
  new HttpProblem(GONE_STATUS, {
    statusCode: GONE_STATUS,
    error: 'Not Found',
    message,
    kind: 'gone',
  });

export const notFound = (kind: string, id: string) => gone(`${kind} "${id}" not found`);

export function found<T>(value: T | null | undefined, kind: string, id: string): T {
  if (value === null || value === undefined) throw notFound(kind, id);
  return value;
}

export const refused = (reason: RefusedReason, message: string, issues?: Issues) =>
  new HttpProblem(REFUSED_STATUS[reason], {
    statusCode: REFUSED_STATUS[reason],
    error: REFUSED_NAME[reason],
    message,
    ...(issues ? { issues } : {}),
    kind: 'refused',
    reason,
  });

const UNAVAILABLE_STATUS = 503;

export const unavailable = (message: string) =>
  new HttpProblem(UNAVAILABLE_STATUS, {
    statusCode: UNAVAILABLE_STATUS,
    error: 'Service Unavailable',
    message,
  });

export const fails = {
  conflict: { [CONFLICT_STATUS]: Conflict },
  gone: { [GONE_STATUS]: Gone },
  invalid: { [REFUSED_STATUS.invalid]: Refused },
  forbidden: { [REFUSED_STATUS.forbidden]: Refused },
  tooLarge: { [REFUSED_STATUS['too-large']]: Refused },
  unsupported: { [REFUSED_STATUS.unsupported]: Refused },
  unfit: { [REFUSED_STATUS.unfit]: Refused },
  tooMany: { [REFUSED_STATUS['too-many']]: Refused },
  unavailable: { [UNAVAILABLE_STATUS]: ApiError },
} as const;

export function errorHandler(err: FastifyError, request: FastifyRequest, reply: FastifyReply) {
  if (err instanceof HttpProblem) return reply.code(err.statusCode).send(err.body);
  if (hasZodFastifySchemaValidationErrors(err)) {
    const issues = err.validation.map((v) => ({
      path: pointerToPath(v.instancePath),
      message: v.message ?? 'Invalid value',
    }));
    const where = contextLabel[err.validationContext ?? 'body'] ?? 'request';
    const first = issues[0]!;
    const more = issues.length > 1 ? ` (and ${issues.length - 1} more)` : '';
    const invalid = refused(
      'invalid',
      `Invalid ${where}: ${first.path || '(root)'}: ${first.message}${more}`,
      issues,
    );
    return reply.code(invalid.statusCode).send(invalid.body);
  }

  const statusCode = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
  if (statusCode >= 500) request.log.error({ err }, 'request failed');
  const meaning = meaningOfStatus(statusCode);
  const body: ApiError = {
    statusCode,
    error: statusCode >= 500 ? 'Internal Server Error' : (err.code ?? 'Error'),
    message: statusCode >= 500 ? 'Internal server error' : err.message,
    ...(meaning.kind === 'conflict' ? { conflicts: [] } : {}),
    ...(meaning.kind === 'offline' ? {} : meaning),
  };
  return reply.code(statusCode).send(body);
}

export const messageOf = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

export const codeOf = (err: unknown): unknown =>
  typeof err === 'object' && err !== null && 'code' in err ? err.code : undefined;
