import type { z } from 'zod';
import { ListHomesResponse } from '@my-home/shared';
import { CheckError, HttpError } from '../exit';
import { describeIssues } from './gh';
import { isFailure, type Method, type SiteClient, type SiteResponse } from './site';

const REMOVABLE =
  /^\/api\/(homes\/[^/?]+\/placements|homes\/[^/?]+\/live\/leases|notes)\/[^/?]+(\?version=\d+)?$/;

export interface Send {
  readonly json?: unknown;
  readonly text?: string;
  readonly form?: FormData;
}

export interface Answer<T> {
  readonly value: T;
  readonly raw: unknown;
  readonly text: string;
}

export function rawItems(answer: Answer<unknown>): unknown[] {
  const items = (answer.raw as { items?: unknown }).items;
  return Array.isArray(items) ? items : [];
}

export function uri(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function pretty(text: string): string {
  return `${JSON.stringify(JSON.parse(text), null, 2)}\n`;
}

export function parseAnswer<T>(
  what: string,
  text: string,
  schema: z.ZodType<T>,
): { value: T; raw: unknown } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new CheckError(`${what} answered no JSON: ${text.slice(0, 120)}`);
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new CheckError(`${what} answered an unexpected shape: ${describeIssues(parsed.error)}`);
  }
  return { value: parsed.data, raw: value };
}

export class Api {
  readonly client: SiteClient;
  private readonly headers: Record<string, string>;

  constructor(client: SiteClient, headers: Record<string, string> = {}) {
    this.client = client;
    this.headers = headers;
  }

  get env(): string {
    return this.client.site.env;
  }

  async send(method: Method, path: string, payload: Send = {}): Promise<SiteResponse> {
    const headers: Record<string, string> = { ...this.headers };
    let body: string | FormData | undefined = payload.form;
    if (payload.json !== undefined || payload.text !== undefined) {
      headers['content-type'] = 'application/json';
      headers.accept = 'application/json';
      body = payload.text ?? JSON.stringify(payload.json);
    }
    const answer = await this.client.request(path, {
      method,
      headers,
      ...(body !== undefined && { body }),
    });
    if (isFailure(answer)) throw new CheckError(answer.message);
    if (answer.status >= 400) {
      throw new HttpError(
        answer.status,
        `HTTP ${answer.status} from ${this.client.site.host}${path}: ${answer.body.slice(0, 300)}`,
      );
    }
    if (answer.status >= 300) {
      throw new CheckError(
        `HTTP ${answer.status} redirect from ${this.client.site.host}${path} to ${(answer.location ?? '').split('?')[0]}`,
      );
    }
    return answer;
  }

  async json<T>(
    schema: z.ZodType<T>,
    method: Method,
    path: string,
    payload?: Send,
  ): Promise<Answer<T>> {
    const answer = await this.send(method, path, payload);
    return { ...parseAnswer(`${method} ${path}`, answer.body, schema), text: answer.body };
  }

  async get<T>(schema: z.ZodType<T>, path: string): Promise<Answer<T>> {
    return this.json(schema, 'GET', path);
  }

  async bytes(path: string): Promise<Buffer> {
    return (await this.send('GET', path)).bytes;
  }

  async remove(path: string): Promise<SiteResponse> {
    if (REMOVABLE.test(path)) return this.send('DELETE', path);
    throw new CheckError(
      `${path} cannot be deleted by an agent: only a placement (to the trash), a note or its own live lease`,
    );
  }

  async defaultHome(): Promise<string> {
    const homes = await this.get(ListHomesResponse, '/api/homes');
    const id = homes.value.items[0]?.id;
    if (!id) throw new CheckError(`no home found on ${this.env}`);
    return id;
  }
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly total: number;
}

export const PAGE = 500;

export async function everyPage<T>(page: (offset: number) => Promise<Page<T>>): Promise<T[]> {
  const all: T[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const next = await page(offset);
    all.push(...next.items);
    if (offset + PAGE >= next.total) return all;
  }
}

export function query(pairs: readonly (readonly [string, string])[]): string {
  return pairs.map(([key, value]) => `${key}=${uri(value)}`).join('&');
}
