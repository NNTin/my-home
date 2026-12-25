import { failureIn, statusOf, type Failure } from '../api/request';

export interface Problem {
  readonly sentence: string;
  readonly details?: string;
}

const LONGEST = 240;
const ADDRESS = /\b[a-z][a-z0-9+.-]*:\/\/[^\s/?#]*([^\s?#]*)(?:[?#]\S*)?/gi;
const QUERY = /(\/[^\s?#]*)[?#]\S*/g;
const SCHEME = /\b(bearer|basic)\s+\S+/gi;
const NAMED = /\b(authorization|cookie|token|api[-_]?key|secret|password)\s*[=:]\s*\S+/gi;
const LONG_SECRET = /\b[A-Za-z0-9_-]{40,}\b/g;

export function technicalLine(text: string): string {
  const line = text
    .replace(ADDRESS, (_, path: string) => path || '/')
    .replace(QUERY, '$1')
    .replace(SCHEME, '$1 …')
    .replace(NAMED, '$1 …')
    .replace(LONG_SECRET, '…')
    .replace(/\s+/g, ' ')
    .trim();
  return line.length > LONGEST ? `${line.slice(0, LONGEST)}…` : line;
}

const isFailure = (cause: object): cause is Failure =>
  'kind' in cause && 'message' in cause && typeof cause.message === 'string';

function detailsOf(cause: unknown): string | undefined {
  if (cause === undefined || cause === null || cause === '') return undefined;
  const failure = failureIn(cause) ?? cause;
  if (typeof failure === 'object' && isFailure(failure)) {
    const line = technicalLine(failure.message);
    const status = statusOf(failure);
    return status === undefined || line.includes(String(status)) ? line : `${line} (${status})`;
  }
  const line = technicalLine(cause instanceof Error ? cause.message : String(cause));
  return line === '' ? undefined : line;
}

export function problem(sentence: string, cause?: unknown): Problem {
  const details = detailsOf(cause);
  return details === undefined || details === sentence ? { sentence } : { sentence, details };
}

const sentenceEnd = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`);

const REASONS: Record<Exclude<Failure['kind'], 'refused'>, string> = {
  offline: 'The server could not be reached.',
  'signed-out': 'Your sign-in has expired.',
  conflict: 'It was changed somewhere else in the meantime.',
  gone: 'It is no longer there.',
};

const REFUSALS: Partial<Record<Extract<Failure, { kind: 'refused' }>['reason'], string>> = {
  forbidden: 'It is not allowed here.',
  'too-large': 'It is too large.',
  unsupported: 'Its format is not supported.',
  'too-many': 'Too many at once: try again in a moment.',
};

export function reasonOf(cause: unknown): string {
  if (cause instanceof TypeError) return REASONS.offline;
  const failure = failureIn(cause) ?? cause;
  if (typeof failure !== 'object' || failure === null || !isFailure(failure)) return '';
  if (failure.kind !== 'refused') return REASONS[failure.kind];
  const said = failure.issues.map((issue) => technicalLine(issue)).filter(Boolean);
  if (said.length > 0) return sentenceEnd(`The server refused it: ${said.join('; ')}`);
  return REFUSALS[failure.reason] ?? '';
}

export class Said extends Error {
  constructor(sentence: string) {
    super(sentence);
    this.name = 'Said';
  }
}

export function failed(what: string, cause: unknown): Problem {
  if (cause instanceof Said) return problem(cause.message);
  const reason = reasonOf(cause);
  return problem(reason === '' ? what : `${what} ${reason}`, cause);
}
