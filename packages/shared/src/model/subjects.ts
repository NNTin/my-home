import { z } from 'zod';
import { catalog } from '../catalog';
import { ModelId, MODEL_NAMES } from './actors';

export function subjectTypeName(id: string): string | undefined {
  const model = ModelId.safeParse(id);
  return model.success ? MODEL_NAMES[model.data] : catalog.get(id)?.name;
}

export const SubjectKind = z.enum(['type', 'use']);
export type SubjectKind = z.infer<typeof SubjectKind>;

export const Subject = z.object({ kind: SubjectKind, id: z.string().min(1).max(64) });
export type Subject = z.infer<typeof Subject>;

export const SubjectRef = Subject.extend({
  name: z.string().nullable(),
  status: z.enum(['current', 'missing']),
});
export type SubjectRef = z.infer<typeof SubjectRef>;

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
  .transform((value): Subject => {
    const at = value.indexOf(':');
    return { kind: value.slice(0, at) as SubjectKind, id: value.slice(at + 1) };
  });
