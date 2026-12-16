import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  Appearance,
  AppearanceRequest,
  MasksHealth,
  MASKS_LIMITS,
  MasksProblem,
} from '@my-home/shared/masks';
import { Problem, problemOf, STATUS } from './problem';
import { oneAtATime } from './queue';

export type Look = (request: AppearanceRequest) => Promise<Appearance>;

export interface ServiceOptions {
  look: () => Look | null;
  log?: (line: string) => void;
}

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MASKS_LIMITS.bodyBytes) throw new Problem('invalid', 'The request is too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Problem('invalid', 'The request is no JSON');
  }
}

async function asked(request: IncomingMessage): Promise<AppearanceRequest> {
  const parsed = AppearanceRequest.safeParse(await bodyOf(request));
  if (!parsed.success) throw new Problem('invalid', 'The request is no crop of a pet');
  return parsed.data;
}

function answer(response: ServerResponse, status: number, body: unknown) {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  });
  response.end(text);
}

export function masksServer({ look, log = console.error }: ServiceOptions): Server {
  const inTurn = oneAtATime();
  const appearance = async (request: IncomingMessage): Promise<Appearance> => {
    const crop = await asked(request);
    return inTurn(async () => {
      if (request.socket.destroyed) throw new Problem('busy', 'The caller left');
      const ready = look();
      if (!ready) throw new Problem('starting', 'The models are loading');
      return Appearance.parse(await ready(crop));
    });
  };
  return createServer(async (request, response) => {
    const route = `${request.method} ${request.url}`;
    if (route === 'GET /health') {
      const status = look() ? 'ok' : 'starting';
      return answer(response, status === 'ok' ? 200 : 503, MasksHealth.parse({ status }));
    }
    if (route !== 'POST /appearance')
      return answer(response, 404, { kind: 'invalid', message: 'Not found' });
    try {
      answer(response, 200, await appearance(request));
    } catch (error) {
      const problem = MasksProblem.parse(problemOf(error));
      if (problem.kind === 'failed')
        log(`masks: a crop failed: ${error instanceof Error ? error.name : 'unknown'}`);
      answer(response, STATUS[problem.kind], problem);
    }
  });
}
