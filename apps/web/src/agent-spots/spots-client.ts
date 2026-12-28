import type { AgentPath } from '../agents/nav';
import type { SpotsChecked, SpotsInput } from './spots-check';
import type { FromSpotsWorker, ToSpotsWorker } from './spots-messages';

export interface SpotsClient {
  checked: Promise<SpotsChecked>;
  path(from: string, to: string): Promise<AgentPath | undefined>;
  close(): void;
}

export function spotsClient(input: SpotsInput): SpotsClient {
  const worker = new Worker(new URL('./spots-worker.ts', import.meta.url), { type: 'module' });
  const asked = new Map<number, (path: AgentPath | undefined) => void>();
  let next = 0;
  const checked = new Promise<SpotsChecked>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<FromSpotsWorker>) => {
      if (data.kind === 'checked') resolve(data.checked);
      else if (data.kind === 'path') {
        asked.get(data.id)?.(data.path);
        asked.delete(data.id);
      } else reject(new Error(data.message));
    };
    worker.onerror = (event) => reject(new Error(event.message || 'the spots worker failed'));
  });
  const send = (message: ToSpotsWorker) => worker.postMessage(message);
  send({ kind: 'check', input });
  return {
    checked,
    path: (from, to) =>
      new Promise((resolve) => {
        const id = next++;
        asked.set(id, resolve);
        send({ kind: 'path', id, from, to });
      }),
    close: () => worker.terminate(),
  };
}
