import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import {
  BROWSER_ARGS,
  checkedRequest,
  checkedView,
  createCapturer,
  createQueue,
  LIMITS,
  RenderProblem,
} from './render.mjs';

const STATUS = { invalid: 400, busy: 503, starting: 503, timeout: 504, view: 502 };

async function bodyOf(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > LIMITS.bodyBytes) throw new RenderProblem('invalid', 'The request is too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RenderProblem('invalid', 'The request is no JSON');
  }
}

export function createRenderServer({
  capture,
  warm = () => {},
  waiting,
  release = null,
  log = console.error,
}) {
  const queue = createQueue({ waiting });
  const answer = (response, status, body) => {
    const text = JSON.stringify(body);
    response.writeHead(status, {
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(text),
      'cache-control': 'no-store',
    });
    response.end(text);
  };
  return createServer(async (request, response) => {
    if (request.method === 'GET' && request.url === '/health') {
      answer(response, 200, { status: 'ok', release, waiting: queue.size });
      return;
    }
    if (request.method === 'POST' && request.url === '/warm') {
      try {
        const asked = checkedView(await bodyOf(request));
        await queue.run(async () => warm(asked));
        answer(response, 202, { status: 'warming' });
      } catch (error) {
        const kind = error instanceof RenderProblem ? error.kind : 'view';
        answer(response, STATUS[kind] ?? 500, {
          kind,
          message: error instanceof RenderProblem ? error.message : 'The view could not start',
        });
      }
      return;
    }
    if (request.method !== 'POST' || request.url !== '/render') {
      answer(response, 404, { kind: 'invalid', message: 'Not found' });
      return;
    }
    try {
      const asked = checkedRequest(await bodyOf(request));
      const images = await queue.run(() => {
        if (request.socket.destroyed) throw new RenderProblem('busy', 'The caller left');
        return capture(asked);
      });
      answer(response, 200, { images });
    } catch (error) {
      const kind = error instanceof RenderProblem ? error.kind : 'view';
      if (kind !== 'invalid' && kind !== 'busy' && kind !== 'starting')
        log(`render: ${kind}: ${error?.message ?? error}`);
      answer(response, STATUS[kind] ?? 500, {
        kind,
        message: error instanceof RenderProblem ? error.message : 'The capture failed',
      });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { chromium } = await import('playwright-core');
  const port = Number(process.env.PORT ?? 3100);
  const capturer = createCapturer({ launch: () => chromium.launch({ args: BROWSER_ARGS }) });
  const server = createRenderServer({
    capture: capturer.shots,
    warm: capturer.warm,
    release: process.env.APP_RELEASE ?? null,
  });
  server.listen(port, process.env.HOST ?? '0.0.0.0', () =>
    console.log(`render listens on ${port}`),
  );
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      server.close(() => void capturer.close().then(() => process.exit(0)));
      server.closeIdleConnections();
    });
  }
}
