import type { ScopeName } from '@my-home/shared/access';
import {
  PICTURES_META,
  type Captured,
  type CaptureRequest,
  type ViewerScene,
} from '@my-home/shared/viewer';
import { z } from 'zod';
import type { Config } from '../core/config';
import { HttpProblem } from '../core/errors';
import { principalAllows, type Principal } from '../core/principal';
import type { HomeReader } from '../read/home-reader';

export interface ToolUi {
  resourceUri?: string;
  visibility?: ('model' | 'app')[];
}

export interface Renderer {
  shots(scene: ViewerScene, shots: CaptureRequest[]): Promise<Captured[]>;
  warm(scene: ViewerScene): void;
}

export interface ToolContext {
  reader: HomeReader;
  caller: Principal;
  environment: Pick<Config, 'environmentName' | 'commit'>;
  renderer?: Renderer | undefined;
}

export interface ToolImage {
  data: Buffer;
  mimeType: 'image/png' | 'image/jpeg';
  label: string;
}

export class Pictured<T> {
  constructor(
    readonly answer: T,
    readonly images: readonly ToolImage[],
  ) {}
}

export const MAX_IMAGE_BYTES = 300_000;
export const MAX_ANSWER_IMAGE_BYTES = 1_000_000;

export interface ToolLimit {
  group: string;
  perMinute: number;
  perHour?: number;
}

export interface Limits {
  take(grantId: string, limit: ToolLimit): number;
}

export interface Tool<I extends z.ZodType = z.ZodType, O extends z.ZodType = z.ZodType> {
  name: string;
  title: string;
  description: string;
  scope: ScopeName | null;
  input: I;
  output: O;
  ui?: ToolUi;
  limit?: ToolLimit | ((input: z.output<I>) => ToolLimit);
  run(
    context: ToolContext,
    input: z.output<I>,
  ): Promise<z.input<O> | Pictured<z.input<O>>> | z.input<O> | Pictured<z.input<O>>;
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

export type ToolErrorCode = 'not-found' | 'invalid' | 'limited' | 'unavailable';

export type ToolContent =
  { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: ToolImage['mimeType'] };

export interface ToolResult {
  content: ToolContent[];
  structuredContent?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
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

export const toolError = (
  code: ToolErrorCode,
  message: string,
  more: Record<string, number> = {},
): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify({ code, message, ...more }) }],
  isError: true,
});

export class Unavailable extends Error {}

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

    async call(
      name: string,
      args: unknown,
      context: ToolContext,
      limits?: Limits,
    ): Promise<ToolResult> {
      const tool = byName.get(name);
      if (!tool) throw new UnknownTool(name);
      if (!principalAllows(context.caller, tool.scope)) {
        throw new ScopeRequired(name, tool.scope ?? '');
      }
      const input = tool.input.safeParse(args ?? {});
      if (!input.success) return toolError('invalid', describeIssue(input.error));
      if (tool.limit && limits) {
        const limit = typeof tool.limit === 'function' ? tool.limit(input.data) : tool.limit;
        const wait = limits.take(context.caller.grantId, limit);
        if (wait > 0) {
          return toolError('limited', `Too many calls: try again in ${wait} seconds`, {
            retryAfterSeconds: wait,
          });
        }
      }
      let answer: unknown;
      try {
        answer = await tool.run(context, input.data);
      } catch (error) {
        if (error instanceof Unavailable) return toolError('unavailable', error.message);
        if (error instanceof HttpProblem && error.body.kind === 'gone') {
          return toolError('not-found', error.message);
        }
        if (error instanceof HttpProblem && error.body.kind === 'refused') {
          return toolError('invalid', error.message);
        }
        throw error;
      }
      const images = answer instanceof Pictured ? answer.images : [];
      const structured = tool.output.parse(
        answer instanceof Pictured ? answer.answer : answer,
      ) as Record<string, unknown>;
      const bytes = images.reduce((sum, image) => sum + image.data.length, 0);
      if (
        bytes > MAX_ANSWER_IMAGE_BYTES ||
        images.some((image) => image.data.length > MAX_IMAGE_BYTES)
      ) {
        return toolError(
          'unavailable',
          'The picture is too large to answer: ask for a smaller one',
        );
      }
      const pictures = images.map((image) => ({
        mimeType: image.mimeType,
        data: image.data.toString('base64'),
      }));
      return {
        content:
          pictures.length === 0
            ? [{ type: 'text', text: JSON.stringify(structured) }]
            : pictures.flatMap((picture, index): ToolContent[] => [
                { type: 'text', text: images[index]!.label },
                { type: 'image', ...picture },
              ]),
        structuredContent: structured,
        ...(tool.ui?.resourceUri !== undefined &&
          pictures.length > 0 && { _meta: { [PICTURES_META]: pictures } }),
      };
    },
  };
}
export type Registry = ReturnType<typeof createRegistry>;
