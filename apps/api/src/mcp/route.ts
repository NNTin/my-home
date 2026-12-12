import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { MCP_PATH, OAUTH_PATHS } from '@my-home/shared/access';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { mcpResource, type Config } from '../core/config';
import { bearerToken, type Principal } from '../core/principal';
import { accessStore } from '../db/access';
import type { Db } from '../db/types';
import { readHome } from '../read/home-reader';
import { accessOptions, type AccessConfig } from '../routes/access';
import { publicPath } from '../routes/public-path';
import { createRegistry, type Renderer, type Tool } from './registry';
import { createRenderer } from './render';
import { mcpServer } from './server';
import { createLimits } from './limits';
import { APP_TOOLS, CAPTURE_TOOLS, RENDER_TOOLS, TOOLS } from './tools';
import { readHostPage, readViewer } from './viewer';

export type McpConfig = AccessConfig &
  Pick<Config, 'environmentName' | 'commit' | 'mcpAppEnabled' | 'renderUrl'>;

export interface McpDeps {
  tools?: readonly Tool[];
  viewer?: () => string | undefined;
  renderer?: (viewer: string) => Renderer | undefined;
  now?: () => Date;
  toolFailed?: (tool: string, error: unknown) => void;
}

const MAX_BODY_BYTES = 256 * 1024;
export const MAX_BATCH = 20;
const principals = new WeakMap<FastifyRequest, Principal>();

interface CallMessage {
  method: 'tools/call';
  params: { name: string };
}

const isCall = (message: unknown): message is CallMessage => {
  if (message === null || typeof message !== 'object') return false;
  const { method, params } = message as { method?: unknown; params?: { name?: unknown } };
  return method === 'tools/call' && typeof params?.name === 'string';
};

const withoutUi = ({ ui: _ui, ...tool }: Tool): Tool => tool;

export const mcpRoutes =
  (db: Db, config: McpConfig, deps: McpDeps = {}): FastifyPluginAsync =>
  async (app) => {
    const viewer = config.mcpAppEnabled ? (deps.viewer ?? readViewer)() : undefined;
    if (config.mcpAppEnabled && viewer === undefined) {
      app.log.warn('The MCP App is on but its viewer is not built: show_home is not offered');
    }
    const rendered = (html: string): Renderer | undefined => {
      const host = readHostPage();
      return config.renderUrl === undefined || host === undefined
        ? undefined
        : createRenderer({
            url: config.renderUrl,
            viewer: html,
            host,
            failed: (why) =>
              app.log.warn({ render: why }, 'The render service did not answer a picture'),
          });
    };
    const renderer = viewer === undefined ? undefined : (deps.renderer ?? rendered)(viewer);
    const registry = createRegistry([
      ...(deps.tools ?? TOOLS),
      ...(viewer === undefined ? [] : APP_TOOLS),
      ...(!config.mcpAppEnabled
        ? []
        : renderer
          ? RENDER_TOOLS
          : viewer === undefined
            ? CAPTURE_TOOLS.map(withoutUi)
            : CAPTURE_TOOLS),
    ]);
    const limits = createLimits(deps.now);
    const store = accessStore(db, accessOptions(config, deps.now, app.log));
    const resource = mcpResource(config);
    const metadata = `${config.publicOrigin}${OAUTH_PATHS.protectedResource}`;
    const challenge = (extra = '') => `Bearer ${extra}resource_metadata="${metadata}"`;

    const authenticate = async (request: FastifyRequest, reply: FastifyReply) => {
      const token = bearerToken(request.headers.authorization);
      const caller = token === undefined ? undefined : await store.authenticate(token);
      if (!caller) {
        return reply
          .code(401)
          .header(
            'www-authenticate',
            challenge(token === undefined ? '' : 'error="invalid_token", '),
          )
          .send({
            statusCode: 401,
            error: 'Unauthorized',
            message: 'A valid bearer token is required',
          });
      }
      principals.set(request, caller);
      return undefined;
    };

    const post = async (request: FastifyRequest, reply: FastifyReply) => {
      const caller = principals.get(request)!;
      const body = request.body;
      if (Array.isArray(body) && body.length > MAX_BATCH) {
        return reply.code(400).send({
          statusCode: 400,
          error: 'Bad Request',
          message: `A request holds ${MAX_BATCH} messages at most`,
        });
      }
      const calls = (Array.isArray(body) ? body : [body]).filter(isCall);
      for (const call of calls) {
        const scope = registry.scopeOf(call.params.name);
        if (scope !== undefined && scope !== null && !caller.scopes.includes(scope)) {
          return reply
            .code(403)
            .header('www-authenticate', challenge(`error="insufficient_scope", scope="${scope}", `))
            .send({
              statusCode: 403,
              error: 'Forbidden',
              message: `The tool ${call.params.name} needs the scope ${scope}`,
            });
        }
      }
      const known = calls.find((call) => registry.scopeOf(call.params.name) !== undefined);
      await store.touch(caller.grantId, known?.params.name ?? null);

      const server = mcpServer({
        registry,
        caller,
        config,
        viewer,
        call: (name, args) =>
          readHome(db, { retentionDays: config.userdataTrashRetentionDays }, (reader) =>
            registry.call(name, args, { reader, caller, environment: config, renderer }, limits),
          ),
        failed: (tool, error) => {
          request.log.error({ err: error, tool }, 'an MCP tool failed');
          deps.toolFailed?.(tool, error);
        },
      });
      const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
      try {
        await server.connect(transport);
        const version = request.headers['mcp-protocol-version'];
        const response = await transport.handleRequest(
          new Request(resource, {
            method: 'POST',
            headers: {
              accept: 'application/json, text/event-stream',
              'content-type': 'application/json',
              ...(typeof version === 'string' ? { 'mcp-protocol-version': version } : {}),
            },
            body: JSON.stringify(body),
          }),
          { parsedBody: body },
        );
        reply.code(response.status);
        const type = response.headers.get('content-type');
        if (type) reply.header('content-type', type);
        return reply.header('cache-control', 'no-store').send(await response.text());
      } finally {
        await server.close();
      }
    };

    publicPath(app, {
      url: MCP_PATH.replace(/^\/api/, ''),
      guard: authenticate,
      handlers: { POST: post },
      bodyLimit: MAX_BODY_BYTES,
    });
  };
