import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type { Config } from '../core/config';
import type { Principal } from '../core/principal';
import { ScopeRequired, UnknownTool, type Registry, type ToolResult } from './registry';
import {
  isPictureUri,
  isViewerUri,
  PICTURE_RESOURCE,
  pictureHtml,
  UI_EXTENSION,
  VIEWER_MIME_TYPE,
  VIEWER_RESOURCE,
  VIEWER_UI,
} from './viewer';

export const SERVER_NAME = 'my-home';

export const INSTRUCTIONS =
  'my-home answers questions about one home: its levels, apartments, rooms, walls, windows, doors, ' +
  'furniture, the catalogue of piece types and the notes. It only reads. Lengths are metres, areas ' +
  'square metres and angles degrees; positions are { x, z } in the plan of the house, with heights ' +
  'as elevations. Every id an answer gives is accepted by the other tools; leave homeId out. Lists ' +
  'take limit and cursor and answer nextCursor. Start with get_home, or with search when you know ' +
  'a word but not an id.';

export const APP_INSTRUCTIONS =
  ' show_home shows the apartment in an interactive 3D viewer, optionally focused on one room.' +
  ' The capture tools answer pictures of the model: a client that shows their view displays each' +
  ' picture to the person there, so say what the picture shows and do not say that it cannot be' +
  ' displayed.';

const RESOURCE_NOT_FOUND = -32002;

export interface McpServerInput {
  registry: Registry;
  caller: Principal;
  config: Pick<Config, 'environmentName' | 'commit'>;
  call: (name: string, args: unknown) => Promise<ToolResult>;
  failed: (tool: string, error: unknown) => void;
  viewer?: string | undefined;
}

export function mcpServer({
  registry,
  caller,
  config,
  call,
  failed,
  viewer,
}: McpServerInput): Server {
  const server = new Server(
    {
      name: SERVER_NAME,
      title: config.environmentName === 'production' ? 'my-home' : 'my-home (staging)',
      version: config.commit ?? 'development',
    },
    {
      capabilities: {
        tools: { listChanged: false },
        ...(viewer !== undefined && {
          resources: { listChanged: false },
          extensions: { [UI_EXTENSION]: {} },
        }),
      },
      instructions: viewer === undefined ? INSTRUCTIONS : INSTRUCTIONS + APP_INSTRUCTIONS,
    },
  );
  if (viewer !== undefined) {
    const pictures = pictureHtml(viewer);
    server.setRequestHandler(ListResourcesRequestSchema, () => ({
      resources: [VIEWER_RESOURCE, PICTURE_RESOURCE],
    }));
    server.setRequestHandler(ListResourceTemplatesRequestSchema, () => ({
      resourceTemplates: [],
    }));
    server.setRequestHandler(ReadResourceRequestSchema, (request) => {
      const { uri } = request.params;
      if (!isViewerUri(uri) && !isPictureUri(uri)) {
        throw new McpError(RESOURCE_NOT_FOUND, 'Resource not found', { uri });
      }
      const text = isPictureUri(uri) ? pictures : viewer;
      return {
        contents: [{ uri, mimeType: VIEWER_MIME_TYPE, text, _meta: { ui: VIEWER_UI } }],
      };
    });
  }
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
