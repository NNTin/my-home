import { z } from 'zod';
import { catalog } from '../catalog';
import { ModelId, MODEL_NAMES } from './actors';
import { UseId } from './dimensions';

export function subjectTypeName(id: string): string | undefined {
  const model = ModelId.safeParse(id);
  return model.success ? MODEL_NAMES[model.data] : catalog.get(id)?.name;
}

export const SubjectKind = z.enum(['type', 'use']);
export type SubjectKind = z.infer<typeof SubjectKind>;

export const TypeSubject = z.object({ kind: z.literal('type'), id: z.string().min(1).max(64) });
export type TypeSubject = z.infer<typeof TypeSubject>;

export const UseSubject = z.object({ kind: z.literal('use'), id: UseId });
export type UseSubject = z.infer<typeof UseSubject>;

export const Subject = z.discriminatedUnion('kind', [TypeSubject, UseSubject]);
export type Subject = z.infer<typeof Subject>;

const refFields = {
  name: z.string().nullable(),
  status: z.enum(['current', 'missing']),
};

export const SubjectRef = z.discriminatedUnion('kind', [
  TypeSubject.extend(refFields),
  UseSubject.extend(refFields),
]);
export type SubjectRef = z.infer<typeof SubjectRef>;

export const subjectOf = (kind: SubjectKind, id: string): Subject =>
  kind === 'type' ? { kind, id } : { kind, id: UseId.parse(id) };

export const subjectKey = (subject: Subject) => `${subject.kind}:${subject.id}`;

export const MAX_SUBJECTS = 10;

export const Subjects = z
  .array(Subject)
  .max(MAX_SUBJECTS)
  .transform((list) => {
    const seen = new Set<string>();
    return list.filter((s) => {
      const key = subjectKey(s);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });

export const SubjectQuery = z
  .string()
  .regex(/^(type|use):.{1,64}$/, 'Use "type:<typeId>" or "use:<useId>"')
  .transform((value) => {
    const at = value.indexOf(':');
    return { kind: value.slice(0, at), id: value.slice(at + 1) };
  })
  .pipe(Subject);
