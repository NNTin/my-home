import type { FastifyRequest } from 'fastify';
import { isIP } from 'node:net';

export const CLIENT_IP_HEADER = 'cf-connecting-ip';

export function clientIp(request: Pick<FastifyRequest, 'headers' | 'ip'>): string {
  const value = request.headers[CLIENT_IP_HEADER];
  const first = (Array.isArray(value) ? value[0] : value)?.trim();
  return first !== undefined && isIP(first) !== 0 ? first : request.ip;
}
