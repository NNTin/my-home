import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { GeneratedImage } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { runTool } from '../../my-home-environments/src/client/tool';
import { REPO } from '../../my-home-environments/src/commands/smoke';
import { EXIT, execute } from '../../my-home-environments/src/exit';
import {
  fakeSite,
  generated,
  photo,
  type Sent,
  status,
} from '../../my-home-environments/src/fixtures';
import { captureIo } from '../../my-home-environments/src/testing';
import { accountLimits, codexExec, codexVersion, lock, newId } from './client/codex';
import { aiImage, type AiDeps } from './commands/ai-image';
import { accountReset, limitMessage, resetFromMessage } from './limits';
import { moveFile } from './files';
import { fill, templateBody } from './prompts';
import { Refused, refuseText } from './rules';

const PHOTO = 'aaaaaaaa-1111-2222-3333-444444444444';
const OTHER = 'bbbbbbbb-1111-2222-3333-444444444444';
const FIRST = 'ai-00000000-0000-0000-0000-000000000001';
const SECOND = 'ai-00000000-0000-0000-0000-000000000002';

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

const work = mkdtempSync(path.join(tmpdir(), 'ai-image-test-'));
const bin = path.join(work, 'bin');
mkdirSync(bin);
for (const [name, text] of Object.entries(STUBS))
  writeFileSync(path.join(bin, name), text, { mode: 0o755 });
const logs = {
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
const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

interface Scene {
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

function scene(setup: Scene = {}) {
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
    id: String(meta.id),
    generator: (meta.generator as GeneratedImage['generator']) ?? 'codex',
    sources: (
      (meta.sources as { kind: 'photo' | 'generated'; id: string; role: 'base' }[]) ?? []
    ).map((source) => ({
      ...source,
      status: source.kind === 'photo' ? (setup.image?.photo ?? ('current' as const)) : 'current',
    })),
    ...(setup.image?.status ? { status: setup.image.status } : {}),
    ...(setup.image?.deletedAt ? { deletedAt: setup.image.deletedAt } : {}),
  });
  const site = fakeSite((request: Sent) => {
    const where = `${request.method} ${request.path}`;
    if (where === 'GET /api/homes') {
      return {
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
    }
    if (request.path === '/api/image-generation/limit') {
      if (request.method === 'PUT') {
        if (setup.api === 'no-limit-write') return status(500, {});
        const body = JSON.parse(request.json ?? '{}') as {
          blockedUntil: string;
          estimated: boolean;
          message: string;
        };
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
    }
    if (request.path === '/api/image-generation/attempts') {
      if (request.method === 'POST') {
        attempts.push(JSON.parse(request.json ?? '{}') as Record<string, unknown>);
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
    }
    if (where === 'POST /api/homes/home/generated-images') {
      if (setup.api === 'no-upload') return status(500, { message: 'store down' });
      const meta = JSON.parse(String(request.form?.get('meta'))) as Record<string, unknown>;
      stored.set(String(meta.id), { meta, image: 'png' });
      return setup.api === 'lost-answer' ? status(502, {}) : status(201, asImage(meta));
    }
    if (request.path.startsWith('/api/homes/home/generated-images')) {
      const items = [...stored.values()].map((entry) => asImage(entry.meta));
      return { items, total: items.length };
    }
    const image = /^\/api\/generated-images\/([^/]+)(\/(image|thumbnail))?$/.exec(request.path);
    if (image?.[1]) {
      const entry = stored.get(image[1]);
      if (!entry) return status(404, { message: 'none' });
      return image[3] ? `bytes-of-${request.path}` : asImage(entry.meta);
    }
    if (request.path === '/api/health/live') return { status: 'ok', uptime: 1, commit: 'c0ffee' };
    if (request.path.endsWith('/image')) return 'webp';
    if (request.path.startsWith('/api/photos/')) {
      const id = request.path.split('/')[3] ?? '';
      return photo(id, {
        pose: { position: { x: 1, y: -1, z: 2 }, yaw: 0.5, pitch: 0 },
        image: { contentType: 'image/webp', width: 1920, height: 2560, byteSize: 10 },
      });
    }
    return status(404, {});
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

const leftovers = () => readdirSync(work).filter((name) => /^my-home-ai-images\./.test(name));

describe('ai-image.sh (ai-image.test.sh)', () => {
  it('cleanup asks Codex once, uploads the PNG with its metadata, records the call and leaves nothing behind', async () => {
    const s = scene();
    const { code, out, err } = await s.run(
      'staging',
      'cleanup',
      PHOTO,
      '--subject',
      'use:souterrain-bed',
      '--subject',
      'type:bed',
    );
    expect([code, out]).toEqual([EXIT.ok, FIRST]);
    expect(s.stored.get(FIRST)?.image).toBe('png');
    expect(leftovers()).toEqual([]);
    expect(existsSync(path.join(work, 'codex-home/generated_images/thread-1'))).toBe(false);
    const meta = s.stored.get(FIRST)?.meta ?? {};
    expect([meta.kind, meta.generator, meta.template]).toEqual(['cleanup', 'codex', 'cleanup@1']);
    expect(meta.sources).toEqual([{ kind: 'photo', id: PHOTO, role: 'base' }]);
    expect([meta.generatorVersion, (meta.params as { structure: number }).structure]).toEqual([
      'codex-cli 0.0.0-fake',
      0.82,
    ]);
    expect(meta.subjects).toEqual([
      { kind: 'use', id: 'souterrain-bed' },
      { kind: 'type', id: 'bed' },
    ]);
    expect(Object.keys(meta).sort()).toEqual([
      'generator',
      'generatorVersion',
      'id',
      'kind',
      'model',
      'params',
      'prompt',
      'sources',
      'subjects',
      'template',
    ]);
    const log = read(logs.codex);
    expect(log).toContain(
      'exec --ephemeral --skip-git-repo-check --ignore-user-config --sandbox read-only',
    );
    expect(log).toContain(`/src/${PHOTO}.jpg`);
    const sent = read(logs.stdin);
    expect(sent).toContain('Call image_gen exactly once');
    expect(sent).toContain(`/src/${PHOTO}.jpg"]`);
    expect(sent).toContain('Primary request: Remove the mess from this room photo');
    expect(sent).not.toContain('{{');
    expect(s.attempts).toEqual([{ skill: 'cleanup', outcome: 'ok', generatedImageId: FIRST }]);
    expect(err).toContain('uploaded as pending');
    expect(
      s.calls().filter((line) => line === 'staging GET /api/image-generation/limit'),
    ).toHaveLength(2);

    const statusOut = (await s.run('staging', 'status')).out;
    expect(statusOut).toContain('not blocked');
    expect(statusOut).toContain('Codex calls in the last 24 hours: 1 of 20');
    expect(statusOut).toContain('5-hour window: 10 % used');

    await s.run(
      'staging',
      'cleanup',
      PHOTO,
      '--keep',
      'the bedding on the bed',
      '--supersedes',
      FIRST,
    );
    expect(read(logs.stdin)).toContain('Also keep unchanged: the bedding on the bed.');
    const second = s.stored.get(SECOND)?.meta ?? {};
    expect([second.supersedesId, (second.params as { keep: string }).keep]).toEqual([
      FIRST,
      'the bedding on the bed',
    ]);

    const listed = await s.run(
      'staging',
      'list',
      '--kind',
      'cleanup',
      '--status',
      'pending',
      '--source',
      `photo:${PHOTO}`,
      '--subject',
      'use:souterrain-bed',
    );
    expect((JSON.parse(listed.out) as { id: string }[]).map((image) => image.id)).toEqual([
      FIRST,
      SECOND,
    ]);
    expect(s.calls()).toContain(
      `staging GET /api/homes/home/generated-images?limit=500&offset=0&kind=cleanup&status=pending&source=photo%3A${PHOTO}&subject=use%3Asouterrain-bed`,
    );

    const dir = path.join(work, 'got');
    const got = await s.run('staging', 'download', '--dir', dir, FIRST);
    expect(read(path.join(dir, `${FIRST}.webp`))).toBe(
      `bytes-of-/api/generated-images/${FIRST}/image`,
    );
    expect((JSON.parse(read(path.join(dir, `${FIRST}.json`))) as { id: string }).id).toBe(FIRST);
    expect(got.out).toContain(`${dir}/${FIRST}.webp\tcleanup\tpending\tfrom photo:${PHOTO}`);
    await s.run('staging', 'download', '--thumbnail', '--dir', dir, FIRST);
    expect(read(path.join(dir, `${FIRST}.webp`))).toContain('/thumbnail');
    expect(
      (await s.run('staging', 'download', '--dir', path.join(REPO, 'tmp-ai-images'), FIRST)).code,
    ).toBe(EXIT.usage);
    expect(existsSync(path.join(REPO, 'tmp-ai-images'))).toBe(false);
    expect((await s.run('staging', 'download', PHOTO)).code).toBe(EXIT.usage);
    expect(
      (await s.run('staging', 'download', 'ai-00000000-0000-0000-0000-000000000009')).code,
    ).toBe(EXIT.error);
  });

  it.each([
    [['production', 'cleanup', PHOTO]],
    [['production', 'list']],
    [['staging', 'cleanup', '--dir', '/tmp/out', PHOTO]],
    [['staging', 'cleanup', PHOTO, OTHER]],
    [['staging', 'cleanup', '../etc/passwd']],
    [['staging', 'cleanup', PHOTO, '--subject', 'bed']],
    [['staging', 'cleanup', PHOTO, '--supersedes', PHOTO]],
    [['staging', 'cleanup', PHOTO, '--crop', '600x600+900+1200']],
    [['staging', 'texture', PHOTO, '--material', 'oak planks']],
    [['staging', 'texture', PHOTO, '--crop', '600x600+900+1200']],
    [
      [
        'staging',
        'texture',
        PHOTO,
        '--crop',
        '600x600+900+1200',
        '--material',
        'oak planks',
        '--metres',
        'wide',
      ],
    ],
    [['staging', 'perspectives', PHOTO]],
    [['staging', 'perspectives', PHOTO, '--object', 'the white cabinet', '--views', 'front,below']],
  ])('%j is refused as a usage error, and nothing goes to Codex', async (args) => {
    const s = scene();
    expect((await s.run(...args)).code).toBe(EXIT.usage);
    expect(read(logs.codex)).not.toContain('exec');
  });

  it('a request about people or the location is refused with exit 3, and nothing is sent or uploaded', async () => {
    const s = scene();
    expect(
      (await s.run('staging', 'perspectives', PHOTO, '--object', 'the person on the sofa')).code,
    ).toBe(EXIT.refused);
    expect(
      (
        await s.run(
          'staging',
          'texture',
          PHOTO,
          '--crop',
          '600x600+900+1200',
          '--material',
          'the street outside',
        )
      ).code,
    ).toBe(EXIT.refused);
    expect(read(logs.codex)).not.toContain('exec');
    expect(s.calls().some((line) => line.includes('generated-images'))).toBe(false);
  });

  it('a block recorded on staging exits 75, names its end, starts no Codex, and status shows it', async () => {
    const s = scene({ block: { until: '2100-01-01T00:00:00.000Z', estimated: false } });
    const { code, err } = await s.run('staging', 'cleanup', PHOTO);
    expect(code).toBe(EXIT.later);
    expect(err).toContain('Codex blocked until 2100-01-01T00:00:00.000Z: no request sent');
    expect(read(logs.codex)).toBe('');
    expect((await s.run('staging', 'status')).out).toContain(
      'blocked until 2100-01-01T00:00:00.000Z: usage limit',
    );
  });

  it('a block in the past no longer blocks; geometry --no-render sends the photo alone with its prompt', async () => {
    const s = scene({ block: { until: '2001-01-01T00:00:00.000Z', estimated: true } });
    expect((await s.run('staging', 'geometry', PHOTO, '--no-render')).code).toBe(EXIT.ok);
    expect(read(logs.stdin)).toContain("draw the room's geometry over it");
    expect(s.renders).toEqual([]);
    expect(read(logs.stdin)).not.toContain('{{');
    const meta = s.stored.get(FIRST)?.meta ?? {};
    expect([meta.template, (meta.sources as unknown[]).length]).toEqual(['geometry@3', 1]);
  });

  it('an unreadable block or call count exits 1 and sends no request', async () => {
    expect((await scene({ api: 'down' }).run('staging', 'cleanup', PHOTO)).code).toBe(EXIT.error);
    expect(read(logs.codex)).toBe('');
    expect((await scene({ api: 'no-attempts' }).run('staging', 'cleanup', PHOTO)).code).toBe(
      EXIT.error,
    );
    expect(read(logs.codex)).toBe('');
  });

  it('the daily cap exits 75, names the cap and starts no Codex', async () => {
    const s = scene({ cap: '1' });
    await s.run('staging', 'geometry', PHOTO, '--no-render');
    writeFileSync(logs.codex, '');
    const { code, err } = await s.run('staging', 'geometry', PHOTO, '--no-render');
    expect(code).toBe(EXIT.later);
    expect(err).toContain('daily cap reached (1 of 1');
    expect(read(logs.codex)).toBe('');
  });

  it('a usage limit exits 75, records the given reset time and the attempt, and blocks the next request', async () => {
    const s = scene({ mode: 'limit' });
    expect((await s.run('staging', 'cleanup', PHOTO)).code).toBe(EXIT.later);
    expect(s.limit()?.blockedUntil.slice(0, 10)).toBe('2100-01-01');
    expect(s.limit()?.estimated).toBe(false);
    expect(s.attempts.at(-1)).toMatchObject({ outcome: 'rate_limited' });
    writeFileSync(logs.codex, '');
    expect((await s.run('staging', 'cleanup', PHOTO)).code).toBe(EXIT.later);
    expect(read(logs.codex)).toBe('');
  });

  it('a limit that cannot be recorded still exits 75 and says so', async () => {
    const { code, err } = await scene({ api: 'no-limit-write', mode: 'limit' }).run(
      'staging',
      'cleanup',
      PHOTO,
    );
    expect(code).toBe(EXIT.later);
    expect(err).toContain('could not be recorded');
  });

  it('a usage limit without a reset time blocks for an hour, as an estimate', async () => {
    const before = Math.floor(Date.now() / 1000);
    const s = scene({ mode: 'limit-no-time' });
    expect((await s.run('staging', 'cleanup', PHOTO)).code).toBe(EXIT.later);
    const blocked = Date.parse(s.limit()?.blockedUntil ?? '') / 1000;
    expect(blocked >= before + 3600 && blocked <= before + 3700).toBe(true);
    expect(s.limit()?.estimated).toBe(true);
  });

  it.each(['limit-code', 'limit-rate', 'limit-http'])(
    'a limit worded as %s exits 75, records a block and blocks the next',
    async (mode) => {
      const s = scene({ mode });
      expect((await s.run('staging', 'cleanup', PHOTO)).code).toBe(EXIT.later);
      expect(s.limit()?.estimated).toBe(true);
      expect(s.attempts.at(-1)).toMatchObject({ outcome: 'rate_limited' });
      writeFileSync(logs.codex, '');
      await s.run('staging', 'cleanup', PHOTO);
      expect(read(logs.codex)).toBe('');
    },
  );

  it("a limit Codex's account reports exits 75 with its reset, before any generation; unreadable limits stop nothing", async () => {
    const s = scene({ account: 'reached' });
    expect((await s.run('staging', 'cleanup', PHOTO)).code).toBe(EXIT.later);
    expect(s.limit()?.blockedUntil).toBe('2100-01-01T00:00:00Z');
    expect(read(logs.codex)).not.toContain('exec');
    expect((await scene({ account: 'silent' }).run('staging', 'cleanup', PHOTO)).code).toBe(
      EXIT.ok,
    );
  });

  it('a refusal by Codex exits 3, no image exits 1, both recorded, nothing uploaded', async () => {
    const s = scene({ mode: 'refused' });
    expect((await s.run('staging', 'cleanup', PHOTO)).code).toBe(EXIT.refused);
    expect(s.attempts.at(-1)).toMatchObject({ outcome: 'refused' });
    process.env.FAKE_MODE = 'nothing';
    expect((await s.run('staging', 'cleanup', PHOTO)).code).toBe(EXIT.error);
    expect(s.attempts.at(-1)).toMatchObject({ outcome: 'error' });
    expect(s.calls().some((line) => line.includes('generated-images'))).toBe(false);
  });

  it('a cleanup of another shape, or whose structure moved, exits 4, is deleted and recorded as rejected', async () => {
    const shape = scene({ resultSize: '1448 1086' });
    expect((await shape.run('staging', 'cleanup', PHOTO)).code).toBe(EXIT.broken);
    expect(leftovers()).toEqual([]);
    expect(shape.attempts.at(-1)).toMatchObject({ outcome: 'rejected-by-check' });
    expect(shape.stored.size).toBe(0);
    const moved = scene({ structure: 'moved' });
    const { code, err } = await moved.run('staging', 'cleanup', PHOTO);
    expect(code).toBe(EXIT.broken);
    expect(err).toContain("the room's structure moved: structure 0.10 minimum 0.60");
    expect(leftovers()).toEqual([]);
    expect(
      (await scene({ structure: 'moved' }).run('staging', 'geometry', PHOTO, '--no-render')).code,
    ).toBe(EXIT.ok);
  });

  it('a structure check that cannot run exits 1 and uploads nothing', async () => {
    const s = scene({ structure: 'broken' });
    expect((await s.run('staging', 'cleanup', PHOTO)).code).toBe(EXIT.error);
    expect(s.stored.size).toBe(0);
  });

  it('a failed upload keeps the image, counts the call, and upload sends it later without Codex', async () => {
    const s = scene({ api: 'no-upload' });
    const { code, err } = await s.run('staging', 'cleanup', PHOTO);
    expect(code).toBe(EXIT.error);
    const saved =
      new RegExp(`${work}/my-home-ai-images\\.[A-Za-z0-9]*/cleanup-[0-9TZ]*\\.png`).exec(
        err,
      )?.[0] ?? '';
    expect(existsSync(saved)).toBe(true);
    expect(s.attempts).toEqual([{ skill: 'cleanup', outcome: 'ok' }]);
    writeFileSync(logs.codex, '');
    const later = scene();
    const uploaded = await later.run('staging', 'upload', saved);
    expect(uploaded.out).toBe(FIRST);
    expect(read(logs.codex)).toBe('');
    expect(readdirSync(path.dirname(saved))).toEqual([]);
    expect((await later.run('staging', 'upload', path.join(work, 'nothing.png'))).code).toBe(
      EXIT.error,
    );
    rmSync(path.dirname(saved), { recursive: true, force: true });
  });

  it('a generated image moved across filesystems (EXDEV) is copied and uploaded as before', async () => {
    const s = scene({
      move: async () => {
        throw Object.assign(new Error('cross-device link not permitted'), { code: 'EXDEV' });
      },
    });
    const { code, out } = await s.run('staging', 'cleanup', PHOTO);
    expect([code, out]).toEqual([EXIT.ok, FIRST]);
    expect(s.stored.get(FIRST)?.image).toBe('png');
    expect(s.attempts).toEqual([{ skill: 'cleanup', outcome: 'ok', generatedImageId: FIRST }]);
    expect(existsSync(path.join(work, 'codex-home/generated_images/thread-1'))).toBe(false);
    expect(leftovers()).toEqual([]);
  });

  it('a move that fails anyway is recorded as an error, and the image stays where Codex put it', async () => {
    const s = scene({
      move: async () => {
        throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
      },
    });
    const { code, err } = await s.run('staging', 'cleanup', PHOTO);
    expect(code).toBe(EXIT.error);
    expect(err).toContain('could not be moved out of');
    expect(s.attempts).toEqual([{ skill: 'cleanup', outcome: 'error' }]);
    expect(existsSync(path.join(work, 'codex-home/generated_images/thread-1/exec-1.png'))).toBe(
      true,
    );
    expect(leftovers()).toEqual([]);
    rmSync(path.join(work, 'codex-home/generated_images/thread-1'), {
      recursive: true,
      force: true,
    });
  });

  it('any failure after the Codex call records the call as an error, so the cap counts it', async () => {
    const s = scene({ resultSize: 'unreadable' });
    expect((await s.run('staging', 'cleanup', PHOTO)).code).toBe(EXIT.error);
    expect(s.attempts).toEqual([{ skill: 'cleanup', outcome: 'error' }]);
  });

  it('an upload whose answer is lost counts as uploaded, once', async () => {
    const s = scene({ api: 'lost-answer' });
    const { code, out } = await s.run('staging', 'cleanup', PHOTO);
    expect([code, out]).toEqual([EXIT.ok, FIRST]);
    expect(s.stored.size).toBe(1);
  });

  it('geometry with a render stores the render first, sends both images, and names the render as a source', async () => {
    const s = scene();
    const { code, out } = await s.run('staging', 'geometry', PHOTO);
    expect([code, out]).toEqual([EXIT.ok, SECOND]);
    expect(s.renders[0]?.slice(0, 2)).toEqual(['staging', '--out']);
    expect(s.renders[0]?.[2]).toContain(`${work}/my-home-ai-images-work.`);
    expect(s.renders[0]?.slice(3)).toEqual(['--home', 'home', '--viewport', '1080x1440', PHOTO]);
    const render = s.stored.get(FIRST)?.meta as {
      kind: string;
      generator: string;
      sources: unknown[];
      params: Record<string, unknown>;
    };
    expect([
      render.kind,
      render.generator,
      render.sources,
      render.params.photoId,
      render.params.commit,
      render.params.viewport,
      (render.params.pose as { yaw: number }).yaw,
    ]).toEqual(['model-render', 'my-home', [], PHOTO, 'c0ffee', '1080x1440', 0.5]);
    expect(s.stored.get(SECOND)?.meta.sources).toEqual([
      { kind: 'photo', id: PHOTO, role: 'base' },
      { kind: 'generated', id: FIRST, role: 'geometry' },
    ]);
    const sent = read(logs.stdin);
    expect(sent).toContain(`/src/${PHOTO}.jpg","${work}`);
    expect(sent).toContain('Image 2: reference only, a render of a 3D model');
    expect(sent).toContain('the photo wins');
    expect(sent).not.toContain('{{');
    expect(s.attempts).toEqual([{ skill: 'geometry', outcome: 'ok', generatedImageId: SECOND }]);
    expect(leftovers()).toEqual([]);
  });

  it('geometry over a cleanup sends the cleanup, shoots the model from its photo and names all three sources', async () => {
    const THIRD = 'ai-00000000-0000-0000-0000-000000000003';
    const FOURTH = 'ai-00000000-0000-0000-0000-000000000004';
    const s = scene();
    await s.run('staging', 'cleanup', PHOTO);
    writeFileSync(logs.codex, '');
    const { code, out } = await s.run('staging', 'geometry', FIRST);
    expect([code, out]).toEqual([EXIT.ok, THIRD]);
    expect(read(logs.codex)).toContain(`/src/${FIRST}.jpg`);
    expect(read(logs.codex)).not.toContain(`/src/${PHOTO}.jpg`);
    expect(s.renders[0]?.slice(3)).toEqual(['--home', 'home', '--viewport', '1080x1440', PHOTO]);
    const render = s.stored.get(SECOND)?.meta as { kind: string; params: { photoId: string } };
    expect([render.kind, render.params.photoId]).toEqual(['model-render', PHOTO]);
    const geometry = s.stored.get(THIRD)?.meta as { sources: unknown; params: unknown };
    expect(geometry.sources).toEqual([
      { kind: 'generated', id: FIRST, role: 'base' },
      { kind: 'photo', id: PHOTO, role: 'reference' },
      { kind: 'generated', id: SECOND, role: 'geometry' },
    ]);
    expect(geometry.params).toEqual({ photoId: PHOTO });
    expect(leftovers()).toEqual([]);

    const alone = await s.run('staging', 'geometry', FIRST, '--no-render');
    expect([alone.code, alone.out]).toEqual([EXIT.ok, FOURTH]);
    expect(s.renders.length).toBe(1);
    expect(s.stored.get(FOURTH)?.meta.sources).toEqual([
      { kind: 'generated', id: FIRST, role: 'base' },
      { kind: 'photo', id: PHOTO, role: 'reference' },
    ]);
  });

  it('geometry refuses an image that is no usable cleanup, before any request to Codex', async () => {
    const s = scene();
    await s.run('staging', 'cleanup', PHOTO);
    await s.run('staging', 'geometry', FIRST, '--no-render');
    writeFileSync(logs.codex, '');
    const refusals: [string[], string][] = [
      [['geometry', SECOND], 'is a geometry image'],
      [['geometry', 'ai-00000000-0000-0000-0000-000000000099'], 'no generated image'],
      [['geometry', FIRST, PHOTO], 'geometry takes one photo or one cleanup image'],
      [['cleanup', FIRST], 'only geometry takes a generated image'],
    ];
    for (const [args, message] of refusals) {
      const { code, err } = await s.run('staging', ...args);
      expect(code).not.toBe(EXIT.ok);
      expect(err).toContain(message);
    }
    const states: [Scene['image'], string][] = [
      [{ status: 'rejected' }, 'rejected by the owner'],
      [{ deletedAt: '2026-01-01T00:00:00.000Z' }, 'in the trash'],
      [{ photo: 'deleted' }, '--no-render'],
    ];
    for (const [image, message] of states) {
      const other = scene();
      await other.run('staging', 'cleanup', PHOTO);
      writeFileSync(logs.codex, '');
      const refused = scene({ image });
      for (const [id, entry] of other.stored) refused.stored.set(id, entry);
      const { code, err } = await refused.run('staging', 'geometry', FIRST);
      expect(code).toBe(EXIT.error);
      expect(err).toContain(message);
    }
    expect(read(logs.codex)).not.toContain('exec');
  });

  it('a failed render exits 1 before any request to Codex, pointing at --no-render', async () => {
    const { code, err } = await scene({ render: 'down' }).run('staging', 'geometry', PHOTO);
    expect(code).toBe(EXIT.error);
    expect(read(logs.codex)).not.toContain('exec');
    expect(err).toContain('--no-render');
  });

  it('a failed upload keeps the render next to the image; upload then sends the render first', async () => {
    const s = scene({ api: 'no-upload' });
    const { err } = await s.run('staging', 'geometry', PHOTO);
    const saved =
      new RegExp(`${work}/my-home-ai-images\\.[A-Za-z0-9]*/geometry-[0-9TZ]*\\.png`).exec(
        err,
      )?.[0] ?? '';
    expect(existsSync(saved.replace(/\.png$/, '.render.png'))).toBe(true);
    const later = scene();
    const { out } = await later.run('staging', 'upload', saved);
    const geometry = later.stored.get(out)?.meta as { sources: { id: string }[] };
    expect(geometry.sources[1]?.id).not.toBe(out);
    expect(later.stored.size).toBe(2);
    rmSync(path.dirname(saved), { recursive: true, force: true });
  });

  it('texture sends only the crop and stores crop, tile size and metres; one that is not square exits 4', async () => {
    const s = scene({ resultSize: '1254 1254' });
    expect(
      (
        await s.run(
          'staging',
          'texture',
          PHOTO,
          '--crop',
          '600x600+900+1200',
          '--material',
          'oak planks',
          '--metres',
          '0.6',
        )
      ).code,
    ).toBe(EXIT.ok);
    expect(read(logs.convert)).toContain('-crop 600x600+900+1200 +repage');
    expect(read(logs.stdin)).toContain("the surface's material only: oak planks,");
    const meta = s.stored.get(FIRST)?.meta as {
      kind: string;
      params: Record<string, unknown>;
      sources: { role: string }[];
    };
    expect([
      meta.kind,
      meta.params.crop,
      meta.params.tileSize,
      meta.params.metres,
      meta.sources[0]?.role,
    ]).toEqual(['texture', '600x600+900+1200', 1254, 0.6, 'reference']);
    process.env.FAKE_RESULT_SIZE = '1448 1086';
    expect(
      (
        await s.run(
          'staging',
          'texture',
          PHOTO,
          '--crop',
          '600x600+900+1200',
          '--material',
          'oak planks',
        )
      ).code,
    ).toBe(EXIT.broken);
  });

  it('perspectives attaches both photos, lists the views in reading order and stores the kind as perspective', async () => {
    const s = scene({ resultSize: '1448 1086' });
    const { code } = await s.run(
      'staging',
      'perspectives',
      PHOTO,
      OTHER,
      '--object',
      'the white cabinet, without the machine on it',
      '--views',
      'front,right,top',
      '--subject',
      'type:cabinet',
    );
    expect(code).toBe(EXIT.ok);
    const sent = read(logs.stdin);
    expect(sent).toContain(`/src/${OTHER}.jpg"]`);
    expect(sent).toContain('in reading order: FRONT, RIGHT, TOP.');
    expect(sent).toContain('Subject: the white cabinet, without the machine on it.');
    const meta = s.stored.get(FIRST)?.meta as {
      kind: string;
      params: { views: string[] };
      sources: { role: string }[];
      subjects: { id: string }[];
    };
    expect([
      meta.kind,
      meta.params.views,
      meta.sources.map((source) => source.role),
      meta.subjects[0]?.id,
    ]).toEqual(['perspective', ['front', 'right', 'top'], ['reference', 'reference'], 'cabinet']);
    expect(s.attempts.at(-1)).toMatchObject({ skill: 'perspectives' });
  });
});

describe('moveFile', () => {
  it('copies and removes when the rename crosses filesystems (EXDEV), as mv did', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'move-'));
    const from = path.join(dir, 'a.png');
    const to = path.join(dir, 'b.png');
    writeFileSync(from, 'png');
    await moveFile(from, to, async () => {
      throw Object.assign(new Error('cross-device link not permitted'), { code: 'EXDEV' });
    });
    expect([read(to), existsSync(from)]).toEqual(['png', false]);
  });

  it('passes any other error on', async () => {
    await expect(
      moveFile('/x', '/y', async () => {
        throw Object.assign(new Error('denied'), { code: 'EACCES' });
      }),
    ).rejects.toThrow('denied');
  });
});

describe('the ai-image decisions', () => {
  it('reads a reset time from the message, as an absolute time or a span', () => {
    const now = Date.parse('2026-12-03T12:00:00Z') / 1000;
    expect(
      new Date(
        (resetFromMessage('try again at Jan 1st, 2100 5:47 PM.', now) ?? 0) * 1000,
      ).getFullYear(),
    ).toBe(2100);
    expect(resetFromMessage('Please try again in 2 hours 5 minutes.', now)).toBe(now + 7500);
    expect(resetFromMessage('try again in 30m', now)).toBe(now + 1800);
    expect(resetFromMessage('no time here', now)).toBeNull();
  });

  it('finds the limit message on its line, and the account reset of a full window first', () => {
    expect(limitMessage('{"type":"error","message":"You have hit your usage limit."}')).toBe(
      'You have hit your usage limit.',
    );
    expect(
      accountReset({
        rateLimits: {
          primary: { usedPercent: 100, resetsAt: 9 },
          secondary: { usedPercent: 50, resetsAt: 5 },
        },
      }),
    ).toBe(9);
    expect(
      accountReset({
        rateLimits: {
          primary: { usedPercent: 10, resetsAt: 9 },
          secondary: { usedPercent: 50, resetsAt: 5 },
        },
      }),
    ).toBe(5);
  });

  it('fills templates and drops trailing empty lines as the shell did', () => {
    expect(templateBody('# x\n\n```text\na\n{{keep}}\n```\n')).toBe('a\n{{keep}}');
    expect(fill('a\n{{keep}}', 'keep', '')).toBe('a');
  });

  it('refuses people and the location, and text that is not one short line', () => {
    expect(() => refuseText('--object', 'the people at the table')).toThrow(Refused);
    expect(() => refuseText('--object', 'a\nb')).toThrow('one line');
    expect(() => refuseText('--object', 'oak chair')).not.toThrow();
  });
});
