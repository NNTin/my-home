import type { CreateGeneratedImageMeta, GeneratedImageStatus } from '@my-home/shared';
import type { z } from 'zod';
import type { ResolvedActor } from '../core/actor';

type CreateMeta = z.output<typeof CreateGeneratedImageMeta>;
type Who = Pick<ResolvedActor, 'actor' | 'username'>;

export const uploadedStatus = (meta: Pick<CreateMeta, 'kind'>, who: Who): GeneratedImageStatus =>
  meta.kind === 'model-render' && who.actor === 'owner' ? 'approved' : 'pending';

export const describedBy = (meta: CreateMeta, who: Who) => ({
  kind: meta.kind,
  status: uploadedStatus(meta, who),
  generator: meta.generator,
  prompt: meta.prompt,
  template: meta.template ?? null,
  model: meta.model ?? null,
  generatorVersion: meta.generatorVersion ?? null,
  params: meta.params,
  actor: who.actor,
  actorName: who.username,
  note: meta.note,
  tags: meta.tags,
  supersedesId: meta.supersedesId ?? null,
});
