import { customType } from 'drizzle-orm/pg-core';
import type { z } from 'zod';

export class ColumnValueError extends Error {
  constructor(
    readonly column: string,
    readonly value: unknown,
    reason: string,
  ) {
    super(`${column} holds ${shown(value)}: ${reason}`);
    this.name = 'ColumnValueError';
  }
}

const MAX_SHOWN = 200;

function shown(value: unknown): string {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > MAX_SHOWN ? `${text.slice(0, MAX_SHOWN)}…` : text;
}

function parsed<S extends z.ZodType>(column: string, schema: S, value: unknown, when: string) {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issues = result.error.issues.map((issue) =>
    issue.path.length > 0 ? `${issue.path.join('.')}: ${issue.message}` : issue.message,
  );
  throw new ColumnValueError(column, value, `this api cannot ${when} it (${issues.join('; ')})`);
}

function fromJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function jsonbColumn<S extends z.ZodType, U>(
  column: string,
  name: string,
  schema: S,
  unreadable: (() => U) | undefined,
) {
  return customType<{ data: z.output<S> | U; driverData: unknown }>({
    dataType: () => 'jsonb',
    toDriver: (value) => {
      parsed(column, schema, value, 'write');
      return JSON.stringify(value);
    },
    fromDriver: (value) => {
      const json = fromJson(value);
      if (!unreadable) return parsed(column, schema, json, 'read');
      const result = schema.safeParse(json);
      return result.success ? result.data : unreadable();
    },
  })(name);
}

export function columnsOf(table: string) {
  function jsonbOf<S extends z.ZodType>(
    name: string,
    schema: S,
  ): ReturnType<typeof jsonbColumn<S, never>>;
  function jsonbOf<S extends z.ZodType, U>(
    name: string,
    schema: S,
    unreadable: () => U,
  ): ReturnType<typeof jsonbColumn<S, U>>;
  function jsonbOf<S extends z.ZodType, U>(name: string, schema: S, unreadable?: () => U) {
    return jsonbColumn(`${table}.${name}`, name, schema, unreadable);
  }
  return {
    textOf: <S extends z.ZodType<string>>(name: string, schema: S) =>
      customType<{ data: z.output<S>; driverData: string }>({
        dataType: () => 'text',
        fromDriver: (value) => parsed(`${table}.${name}`, schema, value, 'read'),
      })(name),
    jsonbOf,
  };
}
