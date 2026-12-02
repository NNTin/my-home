import type { ScopeName } from '@my-home/shared/access';
import { z } from 'zod';
import type { Config } from '../core/config';
import { HttpProblem } from '../core/errors';
import { principalAllows, type Principal } from '../core/principal';
import type { HomeReader } from '../read/home-reader';

export interface ToolUi {
  resourceUri?: string;
  visibility?: ('model' | 'app')[];
}

export interface ToolContext {
  reader: HomeReader;
  caller: Principal;
  environment: Pick<Config, 'environmentName' | 'commit'>;
}

export interface Tool<I extends z.ZodType = z.ZodType, O extends z.ZodType = z.ZodType> {
  name: string;
  title: string;
  description: string;
  scope: ScopeName | null;
  input: I;
  output: O;
  ui?: ToolUi;
  run(context: ToolContext, input: z.output<I>): Promise<z.input<O>> | z.input<O>;
}

export const defineTool = <I extends z.ZodType, O extends z.ZodType>(tool: Tool<I, O>): Tool =>
  tool as unknown as Tool;

export interface ToolDescriptor {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  annotations: {
    title: string;
    readOnlyHint: true;
    idempotentHint: true;
    openWorldHint: false;
  };
  _meta?: { ui: ToolUi };
}

export type ToolErrorCode = 'not-found' | 'invalid';

export interface ToolResult {
  content: { type: 'text'; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: true;
}

export class UnknownTool extends Error {
  constructor(readonly tool: string) {
    super(`Unknown tool: ${tool}`);
  }
}

export class ScopeRequired extends Error {
  constructor(
    readonly tool: string,
    readonly scope: string,
  ) {
    super(`The tool ${tool} needs the scope ${scope}`);
  }
}

const NAME = /^[a-z]+(_[a-z]+)*$/;
const MAX_DESCRIPTION_SENTENCES = 2;

function jsonSchema(schema: z.ZodType, io: 'input' | 'output'): Record<string, unknown> {
  const described: Record<string, unknown> = {
    ...z.toJSONSchema(schema, { target: 'draft-2020-12', io }),
  };
  delete described.$schema;
  return described;
}

export const toolError = (code: ToolErrorCode, message: string): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify({ code, message }) }],
  isError: true,
});

function describeIssue(error: z.ZodError): string {
  const issue = error.issues[0]!;
  const path = issue.path.join('.');
  return `Invalid arguments: ${path === '' ? '' : `${path}: `}${issue.message}`;
}

export function createRegistry(tools: readonly Tool[]) {
  const byName = new Map<string, Tool>();
  for (const tool of tools) {
    if (!NAME.test(tool.name))
      throw new Error(`Tool "${tool.name}": names are verb_noun in snake_case`);
    if (byName.has(tool.name)) throw new Error(`Tool "${tool.name}" is defined twice`);
    const sentences = tool.description.split(/(?<=\.)\s+/).length;
    if (sentences > MAX_DESCRIPTION_SENTENCES) {
      throw new Error(`Tool "${tool.name}": a description has two sentences at most`);
    }
    byName.set(tool.name, tool);
  }

  const describe = (tool: Tool): ToolDescriptor => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: jsonSchema(tool.input, 'input'),
    outputSchema: jsonSchema(tool.output, 'output'),
    annotations: {
      title: tool.title,
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    ...(tool.ui && { _meta: { ui: tool.ui } }),
  });
  const descriptors = new Map(tools.map((tool) => [tool.name, describe(tool)]));

  return {
    tools,

    scopeOf: (name: string): ScopeName | null | undefined => byName.get(name)?.scope,

    list: (caller: Pick<Principal, 'scopes'>): ToolDescriptor[] =>
      tools
        .filter((tool) => principalAllows(caller, tool.scope))
        .map((tool) => descriptors.get(tool.name)!),

    async call(name: string, args: unknown, context: ToolContext): Promise<ToolResult> {
      const tool = byName.get(name);
      if (!tool) throw new UnknownTool(name);
      if (!principalAllows(context.caller, tool.scope)) {
        throw new ScopeRequired(name, tool.scope ?? '');
      }
      const input = tool.input.safeParse(args ?? {});
      if (!input.success) return toolError('invalid', describeIssue(input.error));
      let answer: unknown;
      try {
        answer = await tool.run(context, input.data);
      } catch (error) {
        if (error instanceof HttpProblem && error.body.kind === 'gone') {
          return toolError('not-found', error.message);
        }
        if (error instanceof HttpProblem && error.body.kind === 'refused') {
          return toolError('invalid', error.message);
        }
        throw error;
      }
      const structured = tool.output.parse(answer) as Record<string, unknown>;
      return {
        content: [{ type: 'text', text: JSON.stringify(structured) }],
        structuredContent: structured,
      };
    },
  };
}
export type Registry = ReturnType<typeof createRegistry>;
