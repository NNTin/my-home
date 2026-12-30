import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { type GeneratedImage, Photo } from '@my-home/shared';
import { has, last, type parseOptions } from '../../../my-home-environments/src/args';
import type { Api } from '../../../my-home-environments/src/client/api';
import { CheckError, UsageError } from '../../../my-home-environments/src/exit';
import { fill, viewList } from '../prompts';
import {
  AI_ID,
  CROP,
  type Kind,
  METRES,
  MINUTE,
  PHOTO_ID,
  refuseText,
  SIZE,
  VIEWS,
} from '../rules';

type Options = ReturnType<typeof parseOptions>;

export interface Plan {
  prompt: string;
  params: Record<string, unknown>;
  role: 'base' | 'reference';
}

export interface Target {
  readonly restyle: boolean;
  readonly baseImage: string;
  readonly poseIds: readonly string[];
  readonly photoIds: readonly string[];
  readonly sunMinute: number;
  readonly render: boolean;
  readonly supersedes: string;
}

export const NOON = 720;

function baseImageOf(kind: Kind, ids: readonly string[]): string {
  const id = ids[0] ?? '';
  if (!(kind === 'geometry' || kind === 'restyle') || !AI_ID.test(id)) return '';
  if (ids.length !== 1)
    throw new UsageError(
      kind === 'restyle'
        ? 'restyle takes one photo or one model render'
        : 'geometry takes one photo or one cleanup image',
    );
  return id;
}

function checkPhotoIds(ids: readonly string[]): void {
  for (const id of ids) {
    if (PHOTO_ID.test(id)) continue;
    throw new UsageError(
      `not a photo id: ${id}${AI_ID.test(id) ? ' (only geometry and restyle take a generated image)' : ''}`,
    );
  }
}

function sunMinuteOf(kind: Kind, options: Options, baseImage: string): number {
  const minute = last(options, 'minute');
  if (minute === undefined) return NOON;
  if (kind !== 'restyle' || baseImage)
    throw new UsageError(
      '--minute is for restyle of a photo: a stored render keeps the minute it was shot at',
    );
  if (!MINUTE.test(minute) || Number(minute) > 1439)
    throw new UsageError('--minute is a minute of the day, 0 to 1439');
  return Number(minute);
}

const ONLY_FOR: readonly [option: string, kind: Kind, message: string][] = [
  ['look', 'restyle', '--look is for restyle only'],
  ['no-render', 'geometry', '--no-render is for geometry only'],
  ['metres', 'texture', '--metres is for texture only'],
  ['size', 'artwork', '--size is for artwork only'],
];

function checkOptions(kind: Kind, options: Options): void {
  for (const [option, only, message] of ONLY_FOR)
    if (has(options, option) && kind !== only) throw new UsageError(message);
  if (has(options, 'crop') && kind !== 'texture' && kind !== 'artwork')
    throw new UsageError(`--crop is for texture and artwork only: ${kind} sends the whole photo`);
  if (has(options, 'dir'))
    throw new UsageError('--dir is for download: a generated image is uploaded, not kept');
}

function supersedesOf(options: Options): string {
  const supersedes = last(options, 'supersedes') ?? '';
  if (supersedes && !AI_ID.test(supersedes))
    throw new UsageError(`--supersedes takes an ai- id, not '${supersedes}'`);
  return supersedes;
}

export function targetOf(kind: Kind, ids: readonly string[], options: Options): Target {
  if (!ids.length) throw new UsageError('give a photo id');
  const restyle = kind === 'restyle';
  const baseImage = baseImageOf(kind, ids);
  const poseIds = baseImage ? [] : ids;
  checkPhotoIds(poseIds);
  if (kind !== 'perspectives' && !baseImage && ids.length !== 1)
    throw new UsageError(`${kind} takes one photo`);
  if (ids.length > 4) throw new UsageError('at most 4 photos');
  checkOptions(kind, options);
  const sunMinute = sunMinuteOf(kind, options, baseImage);
  return {
    restyle,
    baseImage,
    poseIds,
    photoIds: restyle ? [] : poseIds,
    sunMinute,
    render: (kind === 'geometry' && !has(options, 'no-render')) || (restyle && !baseImage),
    supersedes: supersedesOf(options),
  };
}

export function unfitBase(image: GeneratedImage, restyle: boolean): string {
  const wanted = restyle ? 'model-render' : 'cleanup';
  if (image.kind !== wanted)
    return restyle
      ? `a ${image.kind} image, and restyle draws a model render again`
      : `a ${image.kind} image, and geometry is drawn over a photo or a cleanup`;
  if (image.deletedAt) return 'in the trash';
  if (image.status === 'rejected') return 'rejected by the owner';
  return '';
}

export function poseOfBase(
  image: GeneratedImage,
  restyle: boolean,
): { photo: string; minute: number | undefined } {
  if (restyle) {
    const minute = image.params.sunMinute;
    return {
      photo: String(image.params.photoId ?? ''),
      minute: typeof minute === 'number' ? minute : undefined,
    };
  }
  const base = image.sources.find(
    (source) => source.kind === 'photo' && source.role === 'base' && source.status === 'current',
  );
  return { photo: base?.id ?? '', minute: undefined };
}

export async function savePhoto(api: Api, dir: string, id: string): Promise<void> {
  try {
    await writeFile(path.join(dir, `${id}.json`), (await api.get(Photo, `/api/photos/${id}`)).text);
  } catch {
    throw new CheckError(`photo ${id} could not be read: no request sent to Codex`);
  }
}

export function sourcesOf(target: Target, posePhoto: string, role: Plan['role']): unknown[] {
  if (!target.baseImage && !target.restyle)
    return target.photoIds.map((id) => ({ kind: 'photo', id, role }));
  return [
    ...(target.baseImage ? [{ kind: 'generated', id: target.baseImage, role: 'base' }] : []),
    ...(posePhoto ? [{ kind: 'photo', id: posePhoto, role: 'reference' }] : []),
  ];
}

export function paramsOf(
  plan: Plan,
  target: Target,
  posePhoto: string,
  minute: number | undefined,
): Record<string, unknown> {
  return {
    ...plan.params,
    ...((target.baseImage || target.restyle) && posePhoto ? { photoId: posePhoto } : {}),
    ...(minute !== undefined ? { sunMinute: minute } : {}),
  };
}

export function restylePlan(options: Options, body: string): Plan {
  const look = last(options, 'look') ?? '';
  if (look) refuseText('--look', look);
  return {
    prompt: fill(body, 'look', look ? `Show above all: ${look}.` : ''),
    params: look ? { look } : {},
    role: 'reference',
  };
}

export function texturePlan(options: Options, body: string): Plan {
  const crop = last(options, 'crop') ?? '';
  const material = last(options, 'material') ?? '';
  const metres = last(options, 'metres') ?? '';
  if (!CROP.test(crop)) throw new UsageError("texture needs --crop WxH+X+Y in the photo's pixels");
  if (!material) throw new UsageError('texture needs --material TEXT: what the surface is made of');
  if (metres && !METRES.test(metres))
    throw new UsageError('--metres is a number of metres, like 0.6');
  refuseText('--material', material);
  return {
    prompt: fill(body, 'material', material),
    params: { crop, material, ...(metres ? { metres: Number(metres) } : {}) },
    role: 'reference',
  };
}

export function artworkPlan(options: Options, body: string): Plan {
  const crop = last(options, 'crop') ?? '';
  const size = last(options, 'size') ?? '';
  const object = last(options, 'object') ?? '';
  if (!CROP.test(crop))
    throw new UsageError(
      "artwork needs --crop WxH+X+Y in the photo's pixels: the frame and a little wall",
    );
  if (!SIZE.test(size))
    throw new UsageError(
      "artwork needs --size WxH: the picture's visible width x height in metres inside the frame, like 0.50x0.70",
    );
  const [width, height] = size.split('x').map(Number) as [number, number];
  if (!(width > 0 && height > 0)) throw new UsageError('--size needs a width and a height above 0');
  if (!object) throw new UsageError('artwork needs --object TEXT: which framed picture');
  refuseText('--object', object);
  const shape = width > height ? 'landscape' : width < height ? 'portrait' : 'square';
  return {
    prompt: fill(
      fill(fill(fill(body, 'object', object), 'width', String(width)), 'height', String(height)),
      'shape',
      shape,
    ),
    params: { crop, size: { width, height }, object },
    role: 'reference',
  };
}

export function planOf(kind: Kind, options: Options, body: string): Plan {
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
    case 'restyle':
      return restylePlan(options, body);
    case 'texture':
      return texturePlan(options, body);
    case 'artwork':
      return artworkPlan(options, body);
  }
}
