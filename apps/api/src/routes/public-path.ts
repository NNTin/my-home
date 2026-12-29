import type { FastifyInstance, FastifyReply, FastifyRequest, HTTPMethods } from 'fastify';

const METHODS: HTTPMethods[] = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
const ALLOWED_HEADERS = 'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id';
const PREFLIGHT_MAX_AGE_S = '86400';
export const PUBLIC_BODY_BYTES = 16 * 1024;

type Handler = (request: FastifyRequest, reply: FastifyReply) => unknown;

export interface PublicPath {
  url: string;
  handlers: Partial<Record<'GET' | 'POST', Handler>>;
  guard?: Handler;
  bodyLimit?: number;
}

export const allowAnyOrigin = (reply: FastifyReply) =>
  reply.header('access-control-allow-origin', '*').header('vary', 'Origin');

export function publicPath(app: FastifyInstance, { url, handlers, guard, bodyLimit }: PublicPath) {
  const served = [...(Object.keys(handlers) as ('GET' | 'POST')[]), 'OPTIONS'];
  const allow = served.join(', ');
  app.route({
    method: METHODS,
    url,
    exposeHeadRoute: false,
    onRequest: (_request, reply, done) => {
      allowAnyOrigin(reply);
      done();
    },
    bodyLimit: bodyLimit ?? PUBLIC_BODY_BYTES,
    handler: async (request, reply) => {
      if (request.method === 'OPTIONS') {
        return reply
          .code(204)
          .header('access-control-allow-methods', allow)
          .header('access-control-allow-headers', ALLOWED_HEADERS)
          .header('access-control-max-age', PREFLIGHT_MAX_AGE_S)
          .send();
      }
      if (guard) {
        await guard(request, reply);
        if (reply.sent) return reply;
      }
      const handler = handlers[request.method as 'GET' | 'POST'];
      if (!handler) {
        return reply
          .code(405)
          .header('allow', allow)
          .send({ statusCode: 405, error: 'Method Not Allowed', message: `Use ${allow}` });
      }
      return handler(request, reply);
    },
  });
}
