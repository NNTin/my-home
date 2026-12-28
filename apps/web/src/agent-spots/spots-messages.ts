import type { AgentPath } from '../agents/nav';
import type { SpotsChecked, SpotsInput } from './spots-check';

export type ToSpotsWorker =
  { kind: 'check'; input: SpotsInput } | { kind: 'path'; id: number; from: string; to: string };

export type FromSpotsWorker =
  | { kind: 'checked'; checked: SpotsChecked }
  | { kind: 'path'; id: number; path: AgentPath | undefined }
  | { kind: 'failed'; message: string };
