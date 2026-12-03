import { z } from 'zod';

export const Tool = z.looseObject({ name: z.string() });
export const Tools = z.array(Tool);
export type Tools = z.infer<typeof Tools>;

export const RpcAnswer = z.object({
  result: z.unknown().optional(),
  error: z.object({ message: z.string() }).optional(),
});

export const ListAnswer = z.object({ tools: Tools });

export const CallAnswer = z.looseObject({
  isError: z.boolean().optional(),
  content: z.array(z.looseObject({ text: z.string().optional() })).optional(),
  structuredContent: z.unknown().optional(),
});

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, inner]) => inner !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, inner]) => `${JSON.stringify(key)}:${canonical(inner)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function withoutScope(tools: readonly Record<string, unknown>[]): Record<string, unknown>[] {
  return tools.map((tool) =>
    Object.fromEntries(Object.entries(tool).filter(([key]) => key !== 'scope')),
  );
}

export interface Goldens {
  readonly base: readonly Record<string, unknown>[];
  readonly app: readonly Record<string, unknown>[] | null;
  readonly render: readonly Record<string, unknown>[] | null;
}

export type Contract = 'render' | 'app' | 'base' | 'none';

export function contractOf(
  listed: readonly Record<string, unknown>[] | null,
  goldens: Goldens,
): Contract {
  if (!listed) return 'none';
  const seen = canonical(listed);
  if (goldens.app && goldens.render) {
    const withRender = [
      ...goldens.base,
      ...goldens.app.filter((tool) => tool.name !== 'capture_top_down'),
      ...goldens.render,
    ];
    if (seen === canonical(withoutScope(withRender))) return 'render';
  }
  if (goldens.app && seen === canonical(withoutScope([...goldens.base, ...goldens.app])))
    return 'app';
  if (seen === canonical(withoutScope(goldens.base))) return 'base';
  return 'none';
}

export interface Said {
  readonly word: 'ok' | 'FAIL' | 'skip';
  readonly text: string;
}

export function contractSaid(
  contract: Contract,
  count: number,
  require: { app: boolean; render: boolean },
): Said {
  switch (contract) {
    case 'render':
      return {
        word: 'ok',
        text: `tools/list is the contract of this commit with the MCP App and its 3D pictures (${count} tools)`,
      };
    case 'app':
      return require.render
        ? {
            word: 'FAIL',
            text: 'tools/list has the 3D pictures (it is the contract without them: is RENDER_URL set, and the render service running?)',
          }
        : {
            word: 'ok',
            text: `tools/list is the contract of this commit with the MCP App (${count} tools)`,
          };
    case 'base':
      return require.app
        ? {
            word: 'FAIL',
            text: 'tools/list has the MCP App (it is the contract without show_home: is MCP_APP_ENABLED set, and the viewer in the api image?)',
          }
        : { word: 'ok', text: `tools/list is the contract of this commit (${count} tools)` };
    case 'none':
      return {
        word: 'FAIL',
        text: 'tools/list is the contract of this commit (it failed, or differs from the golden)',
      };
  }
}

export function unauthorized(status: number, authenticate: string, base: string): boolean {
  return (
    status === 401 &&
    authenticate.includes(`resource_metadata="${base}/.well-known/oauth-protected-resource"`)
  );
}

export function notAllowed(status: number, allow: string): boolean {
  return status === 405 && allow === 'POST, OPTIONS';
}

export function sayLine(said: Said): string {
  return `${said.word.padEnd(5)} ${said.text}`;
}
