import { existsSync, readdirSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import {
  GeneratedImage,
  ImageGenerationLimit,
  ListImageGenerationAttemptsResponse,
  LiveResponse,
  Photo,
} from '@my-home/shared';
import { z } from 'zod';
import { all, has, last, parseOptions } from '../../../my-home-environments/src/args';
import { type Api, parseAnswer, pretty, query } from '../../../my-home-environments/src/client/api';
import { jsonOf } from '../../../my-home-environments/src/client/json';
import { capture, locate, runTool, type Tool } from '../../../my-home-environments/src/client/tool';
import { type Connect, connector } from '../../../my-home-environments/src/commands/context';
import { photos } from '../../../my-home-environments/src/commands/photos';
import { REPO } from '../../../my-home-environments/src/commands/smoke';
import { parseEnvironment } from '../../../my-home-environments/src/environment';
import {
  CheckError,
  type Command,
  execute,
  type Io,
  type Outcome,
  UsageError,
} from '../../../my-home-environments/src/exit';
import { captureIo } from '../../../my-home-environments/src/io';
import { parseSubject } from '../../../my-home-environments/src/photos/decide';
import { listGenerated } from '../../../my-home-environments/src/photos/list';
import { overlayShots } from '../../../my-home-photo-modelling/src/commands/overlay-shots';
import { insideRepo } from '../../../my-home-photo-modelling/src/commands/fetch';
import { scoreOf, shapeProblem, squareProblem, type Structure, viewportOf } from '../checks';
import {
  accountLines,
  accountAllowed,
  accountReset,
  type AccountLimits,
  iso,
  limitMessage,
  mentionsLimit,
  resetFromMessage,
} from '../limits';
import {
  codexExec,
  accountLimits,
  codexVersion,
  lock,
  newId,
  type Lock,
  type Exec,
} from '../client/codex';
import { moveFile, type Rename } from '../files';
import { fill, operatorRequest, readTemplate, viewList } from '../prompts';
import {
  AI_ID,
  CROP,
  KINDS,
  type Kind,
  METRES,
  PHOTO_ID,
  Refused,
  refuseText,
  VIEWS,
} from '../rules';
import { checkStructure, processImageDeps, sizeOf } from './structure-check';

const CodexEvent = z.object({ type: z.string().optional(), thread_id: z.string().optional() });

const USAGE = `ai-image.sh staging <command> ...

Asks Codex for ONE generated image made from the owner's photos, with the prompt template of that kind
(references/prompts/), uploads it to staging's image store and prints its id (ai-<uuid>) on stdout.

  status                                  the recorded block, the Codex calls of the last 24 hours, Codex's limits
  cleanup <photo-id> [--keep TEXT]        the same framing without mess, people and anything legible
  geometry <photo-id|ai-id> [--no-render] the same framing with planes coloured, edges drawn, objects outlined;
                                          a render of the model from the photo's pose is stored and sent along;
                                          an ai- id is a cleanup: the geometry is drawn over it, the
                                          render is shot from the pose of the photo it was made from,
                                          and that photo is named as a source too
  perspectives <photo-id>... --object TEXT [--views front,right,back,top]
                                          one sheet: the object alone, one orthographic view per panel
  texture <photo-id> --crop WxH+X+Y --material TEXT [--metres N]
                                          a square, tileable texture; only the crop is sent; --metres is the
                                          real width one tile covers, measured on the photo
  list [--kind K] [--status S] [--source photo:<id>|generated:<ai-id>] [--subject S] [--since TIME]
                                          the stored generated images as a JSON array, newest first
  download [--dir DIR] [--thumbnail] <ai-id>...
                                          saves <ai-id>.webp and <ai-id>.json into DIR (default: a new temp
                                          dir, never the repository)
  upload <file.png>                       uploads an image an earlier call generated but could not upload

Options of the four kinds: --subject type:<typeId>|use:<useId> (repeatable: what the image shows),
--supersedes <ai-id> (this image replaces that one), --home ID (default: the first home).

Exit codes: 0 done; 75 Codex is blocked by its usage limit or the daily cap is reached (no request was sent;
carry on without the image, never wait or retry); 3 refused (by the rules or by Codex); 4 the result failed
its check and was deleted; 1 any other error; 2 usage.

The block and the calls are kept in staging's database, for every worker. One Codex call at a time on this
machine (a lock). An uploaded image is pending until the owner approves it. Never commit or attach an image.`;

const OPTIONS = {
  dir: 'value',
  home: 'value',
  keep: 'value',
  object: 'value',
  views: 'value',
  crop: 'value',
  material: 'value',
  metres: 'value',
  'no-render': 'flag',
  thumbnail: 'flag',
  supersedes: 'value',
  subject: 'value',
  kind: 'value',
  status: 'value',
  source: 'value',
  since: 'value',
} as const;

const COMMANDS = ['status', 'list', 'download', 'upload', ...KINDS] as const;
type AiCommand = (typeof COMMANDS)[number];

class Stop extends Error {
  readonly outcome: Outcome;

  constructor(outcome: Outcome, message: string) {
    super(message);
    this.outcome = outcome;
  }
}

export interface Codex {
  readonly exec: (exec: Exec) => Promise<number>;
  readonly limits: (bin: string, seconds: number) => Promise<AccountLimits | null>;
  readonly version: (bin: string) => Promise<string>;
}

export interface AiDeps {
  readonly connect: Connect;
  readonly tool: Tool;
  readonly env: NodeJS.ProcessEnv;
  readonly codex: Codex;
  readonly lock: (file: string, waitSeconds: number) => Promise<Lock>;
  readonly newId: (source: string) => Promise<string>;
  readonly render: (args: string[], io: Io) => Promise<number>;
  readonly structure: (source: string, result: string) => Promise<Structure>;
  readonly now: () => number;
  readonly move: Rename;
}

export function processAiDeps(): AiDeps {
  const images = processImageDeps();
  return {
    connect: connector(),
    tool: runTool,
    env: process.env,
    codex: { exec: codexExec, limits: accountLimits, version: codexVersion },
    lock,
    newId,
    render: (args, io) => execute(overlayShots(), args, io),
    structure: (source, result) => checkStructure(images, source, result),
    now: () => Math.floor(Date.now() / 1000),
    move: rename,
  };
}

interface Settings {
  readonly bin: string;
  readonly codexHome: string;
  readonly stateDir: string;
  readonly cap: number;
  readonly callSeconds: number;
  readonly probeSeconds: number;
  readonly lockSeconds: number;
  readonly uuidSource: string;
  readonly model: string;
}

function settingsOf(env: NodeJS.ProcessEnv): Settings {
  const home = env.HOME || homedir();
  return {
    bin: env.MY_HOME_CODEX || 'codex',
    codexHome: env.CODEX_HOME || path.join(home, '.codex'),
    stateDir:
      env.MY_HOME_AI_IMAGES_STATE ||
      path.join(env.XDG_STATE_HOME || path.join(home, '.local/state'), 'my-home-ai-images'),
    cap: Number(env.MY_HOME_AI_IMAGES_DAILY_CAP || 20),
    callSeconds: Number(env.MY_HOME_AI_IMAGES_TIMEOUT || 420),
    probeSeconds: Number(env.MY_HOME_AI_IMAGES_PROBE_TIMEOUT || 15),
    lockSeconds: Number(env.MY_HOME_AI_IMAGES_LOCK_WAIT || 900),
    uuidSource: env.MY_HOME_UUID_SOURCE || '/proc/sys/kernel/random/uuid',
    model: env.MY_HOME_CODEX_MODEL || '',
  };
}

function stamp(seconds: number): string {
  return iso(seconds).replace(/[-:]/g, '');
}

function sourcesLine(image: GeneratedImage): string {
  const sources = image.sources.map(
    (source) =>
      `${source.kind}:${source.id}${source.status !== 'current' ? ` (${source.status})` : ''}`,
  );
  return sources.length ? sources.join(', ') : 'the model';
}

class Run {
  readonly api: Api;
  readonly deps: AiDeps;
  readonly io: Io;
  readonly settings: Settings;

  constructor(deps: AiDeps, io: Io) {
    this.deps = deps;
    this.io = io;
    this.settings = settingsOf(deps.env);
    this.api = deps.connect(parseEnvironment('staging', ['staging'], deps.env));
  }

  say(text: string): void {
    this.io.err(`ai-image.sh: ${text}\n`);
  }

  async limit(): Promise<z.infer<typeof ImageGenerationLimit>> {
    try {
      return (await this.api.get(ImageGenerationLimit, '/api/image-generation/limit')).value;
    } catch {
      throw new CheckError("cannot read Codex's block from staging: no request sent");
    }
  }

  async stopIfBlocked(): Promise<void> {
    const limit = await this.limit();
    if (!limit.blocked) return;
    throw new Stop(
      'later',
      `Codex blocked until ${limit.blockedUntil ?? ''}${limit.estimated ? ' (estimated)' : ''}: no request sent`,
    );
  }

  async recordBlock(until: number, estimated: boolean, message: string): Promise<void> {
    try {
      await this.api.send('PUT', '/api/image-generation/limit', {
        json: { blockedUntil: iso(until), estimated, message: message.slice(0, 500) },
      });
    } catch {
      this.say(
        `the block until ${iso(until)} could not be recorded on staging: tell the orchestrator, and send no request before then`,
      );
    }
  }

  async callsToday(): Promise<number> {
    try {
      return (
        await this.api.get(ListImageGenerationAttemptsResponse, '/api/image-generation/attempts')
      ).value.total;
    } catch {
      throw new CheckError(
        'cannot read the Codex calls of the last 24 hours from staging: no request sent',
      );
    }
  }

  async stopIfCapped(): Promise<void> {
    const calls = await this.callsToday();
    if (calls >= this.settings.cap) {
      throw new Stop(
        'later',
        `daily cap reached (${calls} of ${this.settings.cap} Codex calls in 24 hours): no request sent`,
      );
    }
  }

  recorded = false;

  async recordAttempt(skill: Kind, outcome: string, id = ''): Promise<void> {
    this.recorded = true;
    try {
      await this.api.send('POST', '/api/image-generation/attempts', {
        json: { skill, outcome, ...(id ? { generatedImageId: id } : {}) },
      });
    } catch {
      this.say(`the call (${skill}, ${outcome}) could not be recorded on staging`);
    }
  }

  async stopIfAccountBlocked(): Promise<void> {
    const limits = await this.deps.codex.limits(this.settings.bin, this.settings.probeSeconds);
    if (!limits || accountAllowed(limits)) return;
    const reset = accountReset(limits);
    if (reset !== null)
      await this.recordBlock(reset, false, 'Codex reports its usage limit as reached');
    else
      await this.recordBlock(
        this.deps.now() + 3600,
        true,
        'Codex reports its usage limit as reached, without a reset time',
      );
    await this.stopIfBlocked();
    throw new Stop('later', 'Codex reports its usage limit as reached: no request sent');
  }

  async blockAfterLimit(output: string): Promise<void> {
    const message = limitMessage(output);
    const now = this.deps.now();
    const reset = resetFromMessage(output, now);
    if (reset !== null) {
      await this.recordBlock(reset, false, message || 'usage limit');
      return;
    }
    const limits = await this.deps.codex.limits(this.settings.bin, this.settings.probeSeconds);
    const accountResetAt = limits ? accountReset(limits) : null;
    if (limits && accountResetAt !== null && !accountAllowed(limits)) {
      await this.recordBlock(accountResetAt, false, message || 'usage limit');
      return;
    }
    await this.recordBlock(now + 3600, true, message || 'usage limit, no reset time given');
  }

  async uploadFile(meta: string, image: string): Promise<string | null> {
    const text = await readFile(meta, 'utf8');
    const id = parseAnswer(meta, text, z.object({ id: z.string() })).value.id;
    const form = new FormData();
    form.append('meta', text);
    form.append(
      'image',
      new Blob([new Uint8Array(await readFile(image))], { type: 'image/png' }),
      path.basename(image),
    );
    try {
      await this.api.json(
        GeneratedImage,
        'POST',
        `/api/homes/${await this.home()}/generated-images`,
        { form },
      );
      return id;
    } catch (error) {
      try {
        await this.api.get(GeneratedImage, `/api/generated-images/${id}`);
        return id;
      } catch {
        this.say(
          `the upload to staging failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        return null;
      }
    }
  }

  async uploadSaved(base: string): Promise<string | null> {
    if (existsSync(`${base}.render.json`)) {
      const renderId = await this.uploadFile(`${base}.render.json`, `${base}.render.png`);
      if (!renderId) return null;
      const meta = jsonOf(
        z.looseObject({ sources: z.array(z.unknown()) }),
        await readFile(`${base}.json`, 'utf8'),
      );
      if (!meta) throw new CheckError(`${base}.json does not list the image's sources`);
      meta.sources.push({ kind: 'generated', id: renderId, role: 'geometry' });
      await writeFile(`${base}.json`, JSON.stringify(meta));
      await rm(`${base}.render.json`, { force: true });
      await rm(`${base}.render.png`, { force: true });
    }
    return this.uploadFile(`${base}.json`, `${base}.png`);
  }

  private homeId: string | null = null;
  private homeArg: string | undefined;

  setHome(home: string | undefined): void {
    this.homeArg = home;
  }

  async home(): Promise<string> {
    this.homeId ??= this.homeArg ?? (await this.api.defaultHome());
    return this.homeId;
  }

  async convert(args: readonly string[]): Promise<void> {
    const bin = this.deps.env.MY_HOME_CONVERT || 'convert';
    const result = await capture(this.deps.tool, bin, args);
    if ('missing' in result) throw new CheckError(`missing dependency: ${bin}`);
    if (result.code !== 0) throw new CheckError(`${bin} failed (exit ${result.code})`);
  }
}

function commandOf(name: string | undefined): AiCommand {
  if (!(COMMANDS as readonly string[]).includes(name ?? ''))
    throw new UsageError(`unknown command '${name ?? ''}'`);
  return name as AiCommand;
}

export function aiImage(deps: () => AiDeps = processAiDeps): Command {
  return {
    name: 'ai-image.sh',
    usage: USAGE,
    async main(args, io) {
      const [envArg, kindArg, ...rest] = args;
      if (kindArg === undefined) throw new UsageError('an environment and a command are needed');
      const command = commandOf(kindArg);
      const run = deps();
      parseEnvironment(envArg, ['staging'], run.env);
      const options = parseOptions(rest, OPTIONS);
      const subjects = all(options, 'subject').map((value) => parseSubject('--subject', value));
      const filters = options.given.filter((option) =>
        ['kind', 'status', 'source', 'since'].includes(option.name),
      );
      if (filters.length && command !== 'list') {
        throw new UsageError('--kind, --status, --source and --since are filters of list');
      }
      const ids = [...options.positionals];
      const state = new Run(run, io);
      state.setHome(last(options, 'home'));
      try {
        switch (command) {
          case 'status':
            return await status(state);
          case 'list': {
            if (ids.length) throw new UsageError('list takes no id');
            const pairs = options.given
              .filter((option) =>
                ['kind', 'status', 'source', 'since', 'subject'].includes(option.name),
              )
              .map((option) => [option.name, option.value ?? ''] as const);
            io.out(
              pretty(
                JSON.stringify(
                  (await listGenerated(state.api, await state.home(), query(pairs))).raw,
                ),
              ),
            );
            return 'ok';
          }
          case 'download':
            return await download(state, ids, last(options, 'dir'), has(options, 'thumbnail'));
          case 'upload':
            return await upload(state, ids);
          default:
            return await generate(state, command, ids, options, subjects);
        }
      } catch (error) {
        if (error instanceof Stop) {
          io.err(`ai-image.sh: ${error.message}\n`);
          return error.outcome;
        }
        if (error instanceof Refused) {
          io.err(`ai-image.sh: ${error.message}\n`);
          return 'refused';
        }
        throw error;
      }
    },
  };
}

async function status(state: Run): Promise<Outcome> {
  let limit;
  try {
    limit = (await state.api.get(ImageGenerationLimit, '/api/image-generation/limit')).value;
  } catch {
    throw new CheckError("cannot read Codex's block from staging");
  }
  state.io.out(
    limit.blocked
      ? `blocked until ${limit.blockedUntil ?? ''}${limit.estimated ? ' (estimated)' : ''}: ${limit.message}\n`
      : 'not blocked\n',
  );
  state.io.out(
    `Codex calls in the last 24 hours: ${await state.callsToday()} of ${state.settings.cap}\n`,
  );
  const bin = state.settings.bin;
  const present = bin.includes('/') ? existsSync(bin) : locate(bin, state.deps.env) !== null;
  const limits = present ? await state.deps.codex.limits(bin, state.settings.probeSeconds) : null;
  state.io.out(
    `${limits ? accountLines(limits).join('\n') : 'Codex account: limits not readable'}\n`,
  );
  return 'ok';
}

async function download(
  state: Run,
  ids: string[],
  dirArg: string | undefined,
  thumbnail: boolean,
): Promise<Outcome> {
  if (!ids.length) throw new UsageError('give an ai- id');
  for (const id of ids)
    if (!AI_ID.test(id)) throw new UsageError(`not a generated image's id: ${id}`);
  let dir: string;
  if (dirArg) {
    dir = path.resolve(dirArg);
    if (insideRepo(dir, REPO))
      throw new UsageError(
        `refusing to write images into the repository (${dir}): use a temp directory`,
      );
  } else {
    dir = await mkdtemp(path.join(state.deps.env.TMPDIR || tmpdir(), 'my-home-ai-images.'));
  }
  const created = !existsSync(dir);
  await mkdir(dir, { recursive: true });
  for (const id of ids) {
    let meta;
    try {
      meta = await state.api.get(GeneratedImage, `/api/generated-images/${id}`);
    } catch {
      if (created || !readdirSync(dir).length) await rm(dir, { recursive: true, force: true });
      throw new CheckError(`no generated image ${id} on staging`);
    }
    await writeFile(path.join(dir, `${id}.json`), meta.text);
    const file = path.join(dir, `${id}.webp`);
    await writeFile(
      file,
      await state.api.bytes(`/api/generated-images/${id}/${thumbnail ? 'thumbnail' : 'image'}`),
    );
    state.io.out(
      `${[file, meta.value.kind, meta.value.status, `from ${sourcesLine(meta.value)}`, meta.value.note].join('\t')}\n`,
    );
  }
  state.io.err(`${ids.length} image(s) in ${dir} (rm -rf it when done)\n`);
  return 'ok';
}

async function upload(state: Run, ids: string[]): Promise<Outcome> {
  const file = ids[0] ?? '';
  if (
    ids.length !== 1 ||
    !file.endsWith('.png') ||
    !existsSync(file) ||
    !existsSync(`${file.slice(0, -4)}.json`)
  ) {
    throw new CheckError(
      'upload takes the <file>.png a failed upload named, with its <file>.json next to it',
    );
  }
  const base = file.slice(0, -4);
  const id = await state.uploadSaved(base);
  if (!id) throw new CheckError('the upload failed');
  await rm(file, { force: true });
  await rm(`${base}.json`, { force: true });
  state.io.out(`${id}\n`);
  state.say('uploaded as pending: the owner approves it in the app');
  return 'ok';
}

interface Plan {
  prompt: string;
  params: Record<string, unknown>;
  role: 'base' | 'reference';
}

function planOf(kind: Kind, options: ReturnType<typeof parseOptions>, body: string): Plan {
  const value = (name: string) => last(options, name) ?? '';
  switch (kind) {
    case 'cleanup': {
      const keep = value('keep');
      if (keep) refuseText('--keep', keep);
      return {
        prompt: fill(body, 'keep', keep ? `Also keep unchanged: ${keep}.` : ''),
        params: keep ? { keep } : {},
        role: 'base',
      };
    }
    case 'geometry': {
      const render = !has(options, 'no-render');
      const prompt = render
        ? fill(
            fill(
              body,
              'render_input',
              '; Image 2: reference only, a render of a 3D model of the same room from the same camera',
            ),
            'render_rule',
            ' Image 2 only tells which surfaces, openings and pieces of furniture to expect: where it and the photo disagree, the photo wins. Never copy the position of a line from Image 2 and never draw anything of Image 2 into the result.',
          )
        : fill(fill(body, 'render_input', ''), 'render_rule', '');
      return { prompt, params: {}, role: 'base' };
    }
    case 'perspectives': {
      const object = value('object');
      if (!object) {
        throw new UsageError(
          'perspectives needs --object TEXT: which object, and what stands on it that is not part of it',
        );
      }
      refuseText('--object', object);
      const views = value('views') || 'front,right,back,top';
      if (!VIEWS.test(views))
        throw new UsageError('--views is up to four of front,right,left,back,top');
      return {
        prompt: fill(fill(body, 'object', object), 'views', viewList(views)),
        params: { object, views: views.split(',') },
        role: 'reference',
      };
    }
    case 'texture': {
      const crop = value('crop');
      const material = value('material');
      const metres = value('metres');
      if (!CROP.test(crop))
        throw new UsageError("texture needs --crop WxH+X+Y in the photo's pixels");
      if (!material)
        throw new UsageError('texture needs --material TEXT: what the surface is made of');
      if (metres && !METRES.test(metres))
        throw new UsageError('--metres is a number of metres, like 0.6');
      refuseText('--material', material);
      return {
        prompt: fill(body, 'material', material),
        params: { crop, material, ...(metres ? { metres: Number(metres) } : {}) },
        role: 'reference',
      };
    }
  }
}

function present(bin: string, env: NodeJS.ProcessEnv): boolean {
  return bin.includes('/') ? existsSync(bin) : locate(bin, env) !== null;
}

async function generate(
  state: Run,
  kind: Kind,
  ids: string[],
  options: ReturnType<typeof parseOptions>,
  subjects: { kind: string; id: string }[],
): Promise<Outcome> {
  const { env } = state.deps;
  for (const bin of [
    state.settings.bin,
    env.MY_HOME_CONVERT || 'convert',
    env.MY_HOME_IDENTIFY || 'identify',
    'flock',
  ]) {
    if (!present(bin, env)) throw new CheckError(`missing dependency: ${bin}`);
  }
  if (!ids.length) throw new UsageError('give a photo id');
  const baseImage = kind === 'geometry' && AI_ID.test(ids[0] ?? '') ? (ids[0] ?? '') : '';
  if (baseImage && ids.length !== 1)
    throw new UsageError('geometry takes one photo or one cleanup image');
  const photoIds = baseImage ? [] : ids;
  for (const id of photoIds) {
    if (!PHOTO_ID.test(id)) {
      throw new UsageError(
        `not a photo id: ${id}${AI_ID.test(id) ? ' (only geometry takes a generated image, a cleanup)' : ''}`,
      );
    }
  }
  if (kind !== 'perspectives' && !baseImage && ids.length !== 1)
    throw new UsageError(`${kind} takes one photo`);
  if (ids.length > 4) throw new UsageError('at most 4 photos');
  if (has(options, 'crop') && kind !== 'texture')
    throw new UsageError(`--crop is for texture only: ${kind} sends the whole photo`);
  if (has(options, 'metres') && kind !== 'texture')
    throw new UsageError('--metres is for texture only');
  const supersedes = last(options, 'supersedes') ?? '';
  if (supersedes && !AI_ID.test(supersedes))
    throw new UsageError(`--supersedes takes an ai- id, not '${supersedes}'`);
  if (has(options, 'dir'))
    throw new UsageError('--dir is for download: a generated image is uploaded, not kept');
  const template = readTemplate(kind);
  if (!template.body) throw new UsageError(`no prompt template for ${kind}`);
  const plan = planOf(kind, options, template.body);
  const render = kind === 'geometry' && !has(options, 'no-render');

  await mkdir(state.settings.stateDir, { recursive: true });
  await state.stopIfBlocked();
  await state.stopIfCapped();
  const held = await state.deps.lock(
    path.join(state.settings.stateDir, 'lock'),
    state.settings.lockSeconds,
  );
  const work = await mkdtemp(path.join(env.TMPDIR || tmpdir(), 'my-home-ai-images-work.'));
  try {
    await state.stopIfBlocked();
    await state.stopIfCapped();
    await state.stopIfAccountBlocked();
    const home = await state.home();
    const src = path.join(work, 'src');
    const cwd = path.join(work, 'cwd');
    await mkdir(src, { recursive: true });
    await mkdir(cwd, { recursive: true });
    const sources: string[] = [];
    let posePhoto = photoIds[0] ?? '';
    if (baseImage) {
      let image: GeneratedImage;
      try {
        image = (await state.api.get(GeneratedImage, `/api/generated-images/${baseImage}`)).value;
      } catch {
        throw new CheckError(
          `no generated image ${baseImage} on staging: no request sent to Codex`,
        );
      }
      const unfit =
        image.kind !== 'cleanup'
          ? `a ${image.kind} image, and geometry is drawn over a photo or a cleanup`
          : image.deletedAt
            ? 'in the trash'
            : image.status === 'rejected'
              ? 'rejected by the owner'
              : '';
      if (unfit) throw new CheckError(`${baseImage} is ${unfit}: no request sent to Codex`);
      posePhoto =
        image.sources.find(
          (source) =>
            source.kind === 'photo' && source.role === 'base' && source.status === 'current',
        )?.id ?? '';
      if (render) {
        if (!posePhoto) {
          throw new CheckError(
            `the photo ${baseImage} was made from is gone, and the render needs its pose: no request sent to Codex (geometry --no-render sends the image alone)`,
          );
        }
        try {
          await writeFile(
            path.join(src, `${posePhoto}.json`),
            (await state.api.get(Photo, `/api/photos/${posePhoto}`)).text,
          );
        } catch {
          throw new CheckError(`photo ${posePhoto} could not be read: no request sent to Codex`);
        }
      }
      const webp = path.join(src, `${baseImage}.webp`);
      try {
        await writeFile(webp, await state.api.bytes(`/api/generated-images/${baseImage}/image`));
      } catch {
        throw new CheckError(
          `the image ${baseImage} could not be downloaded: no request sent to Codex`,
        );
      }
      const jpg = path.join(src, `${baseImage}.jpg`);
      await state.convert([webp, '-quality', '92', jpg]);
      sources.push(jpg);
    } else {
      const downloaded = captureIo();
      const code = await execute(
        photos(state.deps.connect),
        ['staging', 'download', '--dir', src, ...photoIds],
        {
          ...downloaded,
          out: () => {},
        },
      );
      if (code !== 0) {
        throw new CheckError(
          `the photos could not be downloaded: ${downloaded.errors().trim().split('\n').slice(-2).join(' ')}`,
        );
      }
    }
    const crop = last(options, 'crop');
    for (const id of photoIds) {
      const webp = path.join(src, `${id}.webp`);
      if (!existsSync(webp)) throw new CheckError(`photo ${id} was not downloaded`);
      const jpg = path.join(src, `${id}.jpg`);
      await state.convert(
        crop
          ? [webp, '-crop', crop, '+repage', '-quality', '95', jpg]
          : [webp, '-quality', '92', jpg],
      );
      sources.push(jpg);
    }

    let renderMeta: Record<string, unknown> | null = null;
    let renderPng = '';
    if (render) {
      const id = posePhoto;
      const photo = parseAnswer(
        'photo',
        await readFile(path.join(src, `${id}.json`), 'utf8'),
        Photo,
      );
      const viewport = viewportOf(photo.value.image);
      const out = path.join(work, 'render');
      const rendered = await state.deps.render(
        ['staging', '--out', out, '--home', home, '--viewport', viewport, id],
        { out: state.io.err, err: state.io.err, stdout: state.io.stdout },
      );
      if (rendered !== 0) {
        throw new CheckError(
          `the render of the model from photo ${id} failed: no request sent to Codex (geometry --no-render sends the photo alone)`,
        );
      }
      renderPng = path.join(out, `${id.slice(0, 8)}-model.png`);
      if (!existsSync(renderPng))
        throw new CheckError(
          `the render of the model from photo ${id} is missing: no request sent to Codex`,
        );
      let deployed = '';
      try {
        deployed = (await state.api.get(LiveResponse, '/api/health/live')).value.commit ?? '';
      } catch {
        deployed = '';
      }
      const raw = photo.raw as { pose: unknown };
      renderMeta = {
        id: await state.deps.newId(state.settings.uuidSource),
        kind: 'model-render',
        generator: 'my-home',
        sources: [],
        params: { photoId: id, pose: raw.pose, viewport, commit: deployed },
      };
      const jpg = path.join(src, 'render.jpg');
      await state.convert([renderPng, '-quality', '92', jpg]);
      sources.push(jpg);
    }

    const operator = readTemplate('operator').body;
    const request = operatorRequest(operator, sources, plan.prompt);
    const imageArgs = sources.flatMap((source) => ['-i', source]);
    const lastFile = path.join(work, 'last.txt');
    const events = path.join(work, 'events.jsonl');
    const stderr = path.join(work, 'stderr.txt');
    const exitCode = await state.deps.codex.exec({
      bin: state.settings.bin,
      cwd,
      timeoutSeconds: state.settings.callSeconds,
      args: [
        'exec',
        '--ephemeral',
        '--skip-git-repo-check',
        '--ignore-user-config',
        '--sandbox',
        'read-only',
        '-C',
        cwd,
        '-c',
        'model_reasoning_effort="low"',
        ...(state.settings.model ? ['-m', state.settings.model] : []),
        '--json',
        '-o',
        lastFile,
        ...imageArgs,
        '-',
      ],
      stdin: request,
      events,
      stderr,
    });
    let unkept: string | null = null;
    try {
      const read = (file: string) =>
        existsSync(file) ? readFile(file, 'utf8') : Promise.resolve('');
      const [eventsText, stderrText, lastText] = [
        await read(events),
        await read(stderr),
        await read(lastFile),
      ];
      const output = `${eventsText}${stderrText}${lastText}`;
      const lastLine = lastText.replace(/\n+$/, '');
      const thread =
        eventsText
          .split('\n')
          .map((line) => jsonOf(CodexEvent, line) ?? {})
          .find((event) => event.type === 'thread.started')?.thread_id ?? '';
      const threadDir = path.join(state.settings.codexHome, 'generated_images', thread);
      let made = '';
      if (
        /^[0-9a-zA-Z-]+$/.test(thread) &&
        existsSync(threadDir) &&
        statSync(threadDir).isDirectory()
      ) {
        made =
          readdirSync(threadDir)
            .filter((name) => name.endsWith('.png'))
            .sort()
            .map((name) => path.join(threadDir, name))[0] ?? '';
      }
      const dropCodexCopy = () =>
        made ? rm(threadDir, { recursive: true, force: true }) : Promise.resolve();

      if (!made && mentionsLimit(output)) {
        await state.blockAfterLimit(output);
        await state.recordAttempt(kind, 'rate_limited');
        await state.stopIfBlocked();
        throw new Stop('later', 'Codex reports its usage limit as reached');
      }
      if (lastLine.startsWith('REFUSED')) {
        await dropCodexCopy();
        await state.recordAttempt(kind, 'refused');
        throw new Stop('refused', `Codex refused: ${lastLine.replace(/^REFUSED: /, '')}`);
      }
      if (!made) {
        await state.recordAttempt(kind, 'error');
        throw new CheckError(
          `Codex made no image (exit ${exitCode}): ${lastLine || stderrText.trim().split('\n').slice(-3).join(' ')}`,
        );
      }

      const kept = await mkdtemp(path.join(env.TMPDIR || tmpdir(), 'my-home-ai-images.'));
      unkept = kept;
      const base = path.join(kept, `${kind}-${stamp(state.deps.now())}`);
      try {
        await moveFile(made, `${base}.png`, state.deps.move);
      } catch (error) {
        await rm(kept, { recursive: true, force: true });
        throw new CheckError(
          `the image Codex made could not be moved out of ${made}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      await dropCodexCopy();
      const images = { tool: state.deps.tool, env };
      const size = await sizeOf(images, `${base}.png`);
      let problem: string | null = null;
      const params: Record<string, unknown> = {
        ...plan.params,
        ...(baseImage && posePhoto ? { photoId: posePhoto } : {}),
      };
      if (kind === 'cleanup' || kind === 'geometry') {
        problem = shapeProblem(size, await sizeOf(images, sources[0] ?? ''));
        if (!problem && kind === 'cleanup') {
          let verdict: Structure;
          try {
            verdict = await state.deps.structure(sources[0] ?? '', `${base}.png`);
          } catch {
            await state.recordAttempt(kind, 'error');
            await rm(kept, { recursive: true, force: true });
            throw new CheckError('the structure check failed to run: the image was deleted');
          }
          if (verdict.kept) params.structure = scoreOf(verdict.line);
          else problem = `the room's structure moved: ${verdict.line}`;
        }
      } else if (kind === 'texture') {
        problem = squareProblem(size);
        if (!problem) params.tileSize = size.width;
      }
      if (problem) {
        await rm(kept, { recursive: true, force: true });
        await state.recordAttempt(kind, 'rejected-by-check');
        throw new Stop('broken', `rejected: ${problem}`);
      }

      const meta = {
        id: await state.deps.newId(state.settings.uuidSource),
        kind: kind.replace(/s$/, ''),
        generator: 'codex',
        template: template.id,
        model: state.settings.model || 'codex default',
        generatorVersion: await state.deps.codex.version(state.settings.bin),
        sources: baseImage
          ? [
              { kind: 'generated', id: baseImage, role: 'base' },
              ...(posePhoto ? [{ kind: 'photo', id: posePhoto, role: 'reference' }] : []),
            ]
          : photoIds.map((id) => ({ kind: 'photo', id, role: plan.role })),
        params,
        prompt: plan.prompt,
        ...(supersedes ? { supersedesId: supersedes } : {}),
        ...(subjects.length ? { subjects } : {}),
      };
      await writeFile(`${base}.json`, JSON.stringify(meta, null, 2));
      if (renderMeta) {
        await writeFile(`${base}.render.json`, JSON.stringify(renderMeta));
        await moveFile(renderPng, `${base}.render.png`, state.deps.move);
      }
      const id = await state.uploadSaved(base);
      if (!id) {
        await state.recordAttempt(kind, 'ok');
        unkept = null;
        throw new CheckError(
          `the image was generated but not uploaded. It is kept in ${kept}: when staging answers again, run 'ai-image.sh staging upload ${base}.png' (no new Codex call), or delete the directory`,
        );
      }
      await rm(kept, { recursive: true, force: true });
      await state.recordAttempt(kind, 'ok', id);
      state.io.out(`${id}\n`);
      state.say(
        `uploaded as pending: look at it with 'ai-image.sh staging download ${id}'; the owner approves it in the app`,
      );
      return 'ok';
    } catch (error) {
      if (unkept) await rm(unkept, { recursive: true, force: true });
      if (!(error instanceof Stop) && !state.recorded) await state.recordAttempt(kind, 'error');
      throw error;
    }
  } finally {
    held.release();
    await rm(work, { recursive: true, force: true });
  }
}
