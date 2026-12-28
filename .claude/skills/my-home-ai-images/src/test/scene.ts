import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type GeneratedImage, GeneratedImageId } from '@my-home/shared';
import { z } from 'zod';
import { jsonOf } from '../../../my-home-environments/src/client/json';
import { runTool } from '../../../my-home-environments/src/client/tool';
import { execute } from '../../../my-home-environments/src/exit';
import {
  fakeSite,
  generated,
  photo,
  type Sent,
  status,
} from '../../../my-home-environments/src/fixtures';
import { captureIo } from '../../../my-home-environments/src/testing';
import { accountLimits, codexExec, codexVersion, lock, newId } from '../client/codex';
import { aiImage, type AiDeps } from '../commands/ai-image';

const Body = z.record(z.string(), z.unknown());
const bodyOf = (text: string | null | undefined): Record<string, unknown> =>
  jsonOf(Body, text ?? '{}') ?? {};
const LimitBody = z.object({
  blockedUntil: z.string(),
  estimated: z.boolean(),
  message: z.string(),
});
const HOMES = {
  items: [
    {
      id: 'home',
      name: 'h',
      schemaVersion: 1,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ],
};

export const PHOTO = 'aaaaaaaa-1111-2222-3333-444444444444';
export const OTHER = 'bbbbbbbb-1111-2222-3333-444444444444';
export const FIRST = 'ai-00000000-0000-0000-0000-000000000001';
export const SECOND = 'ai-00000000-0000-0000-0000-000000000002';

const STUBS: Record<string, string> = {
  uuid: `#!/usr/bin/env bash
mkdir -p "$API_STATE"
n=$(($(cat "$API_STATE/uuids" 2>/dev/null || echo 0) + 1))
echo "$n" >"$API_STATE/uuids"
printf '00000000-0000-0000-0000-%012d\\n' "$n"
`,
  convert: `#!/usr/bin/env bash
printf '%s\\n' "$*" >>"$CONVERT_LOG"
for last; do :; done
printf 'img' >"$last"
`,
  identify: `#!/usr/bin/env bash
for last; do :; done
case $last in
  *.png) echo "\${FAKE_RESULT_SIZE:-1086 1448}" ;;
  *) echo "1920 2560" ;;
esac
`,
  codex: `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >>"$CODEX_LOG"
case \${1-} in
  --version) echo "codex-cli 0.0.0-fake" ;;
  app-server)
    while IFS= read -r line; do
      [[ $line == *'"id":2'* ]] || continue
      case \${FAKE_ACCOUNT:-ok} in
        ok) echo '{"id":2,"result":{"ordinaryUsageAllowed":true,"rateLimits":{"primary":{"usedPercent":10,"resetsAt":4102444800},"secondary":{"usedPercent":5,"resetsAt":4102448400},"rateLimitReachedType":null}}}' ;;
        reached) echo '{"id":2,"result":{"ordinaryUsageAllowed":false,"rateLimits":{"primary":{"usedPercent":100,"resetsAt":4102444800},"secondary":{"usedPercent":50,"resetsAt":4102448400},"rateLimitReachedType":"primary"}}}' ;;
      esac
      exit 0
    done
    ;;
  exec)
    last=''
    while [[ $# -gt 0 ]]; do
      [[ $1 != -o ]] || last=$2
      shift
    done
    cat >"$CODEX_STDIN"
    case \${FAKE_MODE:-ok} in
      ok)
        echo '{"type":"thread.started","thread_id":"thread-1"}'
        mkdir -p "$CODEX_HOME/generated_images/thread-1"
        printf 'png' >"$CODEX_HOME/generated_images/thread-1/exec-1.png"
        echo OK >"$last"
        ;;
      limit)
        echo '{"type":"thread.started","thread_id":"thread-2"}'
        echo '{"type":"error","message":"You have hit your usage limit. Upgrade to Pro or try again at Jan 1st, 2100 5:47 PM."}'
        exit 1
        ;;
      limit-no-time) echo '{"type":"error","message":"You have hit your usage limit."}'; exit 1 ;;
      limit-code) echo '{"type":"error","error":{"type":"usage_limit_reached"}}'; exit 1 ;;
      limit-rate) echo '{"type":"turn.failed","error":{"message":"rate_limit_exceeded"}}'; exit 1 ;;
      limit-http) echo 'error: 429 Too Many Requests' >&2; exit 1 ;;
      refused)
        echo '{"type":"thread.started","thread_id":"thread-3"}'
        echo 'REFUSED: not this one' >"$last"
        ;;
      nothing)
        echo '{"type":"thread.started","thread_id":"thread-4"}'
        echo OK >"$last"
        ;;
    esac
    ;;
esac
`,
};

export const work = mkdtempSync(path.join(tmpdir(), 'ai-image-test-'));
const bin = path.join(work, 'bin');
mkdirSync(bin);
for (const [name, text] of Object.entries(STUBS))
  writeFileSync(path.join(bin, name), text, { mode: 0o755 });
export const logs = {
  codex: path.join(work, 'codex.log'),
  stdin: path.join(work, 'codex.stdin'),
  convert: path.join(work, 'convert.log'),
};
Object.assign(process.env, {
  CODEX_LOG: logs.codex,
  CODEX_STDIN: logs.stdin,
  CONVERT_LOG: logs.convert,
  CODEX_HOME: path.join(work, 'codex-home'),
});
export const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

export interface Scene {
  api?: 'down' | 'no-attempts' | 'no-limit-write' | 'no-upload' | 'lost-answer';
  mode?: string;
  account?: string;
  resultSize?: string;
  structure?: 'kept' | 'moved' | 'broken';
  render?: 'ok' | 'down';
  cap?: string;
  block?: { until: string; estimated: boolean };
  move?: (from: string, to: string) => Promise<void>;
  image?: { status?: GeneratedImage['status']; deletedAt?: string; photo?: 'deleted' };
}

export function scene(setup: Scene = {}) {
  const state = path.join(work, `api-${Math.random().toString(36).slice(2)}`);
  mkdirSync(state, { recursive: true });
  for (const file of Object.values(logs)) writeFileSync(file, '');
  Object.assign(process.env, {
    API_STATE: state,
    FAKE_MODE: setup.mode ?? 'ok',
    FAKE_ACCOUNT: setup.account ?? 'ok',
    FAKE_RESULT_SIZE: setup.resultSize ?? '1086 1448',
  });
  let limit: { blockedUntil: string; estimated: boolean; message: string } | null = setup.block
    ? { blockedUntil: setup.block.until, estimated: setup.block.estimated, message: 'usage limit' }
    : null;
  const attempts: Record<string, unknown>[] = [];
  const stored = new Map<string, { meta: Record<string, unknown>; image: string }>();
  const renders: string[][] = [];
  const asImage = (meta: Record<string, unknown>): GeneratedImage => ({
    ...generated(1, (meta.kind as GeneratedImage['kind']) ?? 'cleanup', 'pending', []),
    id: GeneratedImageId.parse(meta.id),
    ...(meta.params ? { params: meta.params as Record<string, unknown> } : {}),
    sources: (
      (meta.sources as { kind: 'photo' | 'generated'; id: string; role: 'base' }[]) ?? []
    ).map((source) => ({
      ...source,
      status: source.kind === 'photo' ? (setup.image?.photo ?? ('current' as const)) : 'current',
    })),
    ...(setup.image?.status ? { status: setup.image.status } : {}),
    ...(setup.image?.deletedAt ? { deletedAt: setup.image.deletedAt } : {}),
  });
  const limitRoute = (request: Sent) => {
    if (request.method === 'PUT') {
      if (setup.api === 'no-limit-write') return status(500, {});
      const body = LimitBody.parse(bodyOf(request.json));
      limit = body;
      return {
        provider: 'codex',
        blocked: true,
        ...body,
        recordedBy: 'agent',
        recordedAt: '2026-01-01T00:00:00Z',
      };
    }
    if (setup.api === 'down') return status(500, {});
    const blocked = !!limit && Date.parse(limit.blockedUntil) > Date.now();
    return {
      provider: 'codex',
      blocked,
      blockedUntil: limit?.blockedUntil ?? null,
      estimated: limit?.estimated ?? false,
      message: limit?.message ?? '',
      recordedBy: null,
      recordedAt: null,
    };
  };
  const attemptsRoute = (request: Sent) => {
    if (request.method === 'POST') {
      attempts.push(bodyOf(request.json));
      return status(201, {
        id: '00000000-0000-4000-8000-000000000001',
        provider: 'codex',
        skill: 'cleanup',
        outcome: 'ok',
        generatedImageId: null,
        actor: 'agent',
        at: '2026-01-01T00:00:00Z',
      });
    }
    if (setup.api === 'no-attempts') return status(500, {});
    return { items: [], total: attempts.length, since: '2026-01-01T00:00:00Z' };
  };
  const uploadRoute = (request: Sent) => {
    if (setup.api === 'no-upload') return status(500, { message: 'store down' });
    const meta = bodyOf(String(request.form?.get('meta')));
    stored.set(String(meta.id), { meta, image: 'png' });
    return setup.api === 'lost-answer' ? status(502, {}) : status(201, asImage(meta));
  };
  const imageRoute = (request: Sent, image: RegExpExecArray) => {
    const entry = stored.get(image[1] ?? '');
    if (!entry) return status(404, { message: 'none' });
    return image[3] ? `bytes-of-${request.path}` : asImage(entry.meta);
  };
  const otherRoute = (request: Sent) => {
    if (request.path === '/api/health/live') return { status: 'ok', uptime: 1, commit: 'c0ffee' };
    if (request.path.endsWith('/image')) return 'webp';
    if (!request.path.startsWith('/api/photos/')) return status(404, {});
    return photo(request.path.split('/')[3] ?? '', {
      pose: { position: { x: 1, y: -1, z: 2 }, yaw: 0.5, pitch: 0 },
      image: { contentType: 'image/webp', width: 1920, height: 2560, byteSize: 10 },
    });
  };
  const site = fakeSite((request: Sent) => {
    const where = `${request.method} ${request.path}`;
    if (where === 'GET /api/homes') return HOMES;
    if (request.path === '/api/image-generation/limit') return limitRoute(request);
    if (request.path === '/api/image-generation/attempts') return attemptsRoute(request);
    if (where === 'POST /api/homes/home/generated-images') return uploadRoute(request);
    if (request.path.startsWith('/api/homes/home/generated-images')) {
      const items = [...stored.values()].map((entry) => asImage(entry.meta));
      return { items, total: items.length };
    }
    const image = /^\/api\/generated-images\/([^/]+)(\/(image|thumbnail))?$/.exec(request.path);
    if (image?.[1]) return imageRoute(request, image);
    return otherRoute(request);
  });
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    TMPDIR: work,
    MY_HOME_CODEX: path.join(bin, 'codex'),
    MY_HOME_CONVERT: path.join(bin, 'convert'),
    MY_HOME_IDENTIFY: path.join(bin, 'identify'),
    MY_HOME_UUID_SOURCE: path.join(bin, 'uuid'),
    MY_HOME_AI_IMAGES_STATE: path.join(work, 'state'),
    MY_HOME_AI_IMAGES_PROBE_TIMEOUT: '5',
    ...(setup.cap ? { MY_HOME_AI_IMAGES_DAILY_CAP: setup.cap } : {}),
  };
  delete env.MY_HOME_CODEX_MODEL;
  const deps: AiDeps = {
    connect: site.connect,
    tool: runTool,
    env,
    codex: { exec: codexExec, limits: accountLimits, version: codexVersion },
    lock,
    newId,
    render: async (args) => {
      renders.push(args);
      if (setup.render === 'down') return 1;
      const out = args[args.indexOf('--out') + 1] ?? '';
      mkdirSync(out, { recursive: true });
      writeFileSync(path.join(out, `${(args.at(-1) ?? '').slice(0, 8)}-model.png`), 'render');
      return 0;
    },
    structure: async () => {
      if (setup.structure === 'broken') throw new Error('broken');
      return setup.structure === 'moved'
        ? {
            kept: false,
            score: 0.1,
            line: "structure 0.10 minimum 0.60 (0.46 of the result's edges on the photo's, chance 0.40)",
          }
        : {
            kept: true,
            score: 0.82,
            line: "structure 0.82 minimum 0.60 (0.90 of the result's edges on the photo's, chance 0.40)",
          };
    },
    now: () => Math.floor(Date.now() / 1000),
    move: setup.move ?? rename,
  };
  return {
    site,
    stored,
    attempts,
    renders,
    limit: () => limit,
    run: async (...args: string[]) => {
      const io = captureIo();
      const code = await execute(
        aiImage(() => deps),
        args,
        io,
      );
      return { code, out: io.output().trim(), err: io.errors() };
    },
    calls: () => site.lines(),
  };
}

export const leftovers = () =>
  readdirSync(work).filter((name) => /^my-home-ai-images\./.test(name));
