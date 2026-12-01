import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import type { Config } from '../core/config';
import type { Principal } from '../core/principal';
import { ScopeRequired, UnknownTool, type Registry, type ToolResult } from './registry';

export const SERVER_NAME = 'my-home';

export const INSTRUCTIONS =
  'my-home answers questions about one home: its levels, apartments, rooms, walls, windows, doors, ' +
  'furniture, the catalogue of piece types and the notes. It only reads. Lengths are metres, areas ' +
  'square metres and angles degrees; positions are { x, z } in the plan of the house, with heights ' +
  'as elevations. Every id an answer gives is accepted by the other tools; leave homeId out. Lists ' +
  'take limit and cursor and answer nextCursor. Start with get_home, or with search when you know ' +
  'a word but not an id.';

export interface McpServerInput {
  registry: Registry;
  caller: Principal;
  config: Pick<Config, 'environmentName' | 'commit'>;
  call: (name: string, args: unknown) => Promise<ToolResult>;
  failed: (tool: string, error: unknown) => void;
}

export function mcpServer({ registry, caller, config, call, failed }: McpServerInput): Server {
  const server = new Server(
    {
      name: SERVER_NAME,
      title: config.environmentName === 'production' ? 'my-home' : 'my-home (staging)',
      version: config.commit ?? 'development',
    },
    { capabilities: { tools: { listChanged: false } }, instructions: INSTRUCTIONS },
  );
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: registry.list(caller) }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    try {
      return { ...(await call(request.params.name, request.params.arguments)) };
    } catch (error) {
      if (error instanceof UnknownTool || error instanceof ScopeRequired) {
        throw new McpError(ErrorCode.InvalidParams, error.message);
      }
      failed(request.params.name, error);
      throw new McpError(ErrorCode.InternalError, 'Internal error');
    }
  });
  return server;
}
