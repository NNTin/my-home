import { PICTURES_META, type HostContext } from '@my-home/shared/viewer';
import { createScope } from '../scope/scope';
import type { Bridge, BridgeHandlers, ToolResult } from './bridge';

export const PICTURES_VIEW = 'pictures';
export const APP = { name: 'my-home pictures', version: '1' } as const;

const SHOWN = ['image/jpeg', 'image/png'];

export interface Picture {
  mimeType: string;
  data: string;
  label: string;
}

export interface PicturesState {
  phase: 'waiting' | 'shown' | 'problem' | 'ended';
  message: string;
  pictures: readonly Picture[];
  context: HostContext;
}

export const MESSAGES = {
  waiting: 'Taking the picture…',
  none: 'The answer held no picture',
  failed: 'The picture could not be taken',
  cancelled: 'The picture was cancelled',
  ended: 'The connection to the host ended',
} as const;

const labelsOf = (structured: Record<string, unknown> | undefined): string[] => {
  const images = structured?.images;
  if (!Array.isArray(images)) return [];
  return images.map((image: unknown) =>
    image !== null &&
    typeof image === 'object' &&
    'label' in image &&
    typeof image.label === 'string'
      ? image.label
      : '',
  );
};

function pictured(blocks: readonly unknown[], labels: readonly string[]): Picture[] {
  return blocks.flatMap((block, index) =>
    block !== null &&
    typeof block === 'object' &&
    'data' in block &&
    typeof block.data === 'string' &&
    block.data !== '' &&
    'mimeType' in block &&
    typeof block.mimeType === 'string' &&
    SHOWN.includes(block.mimeType)
      ? [{ mimeType: block.mimeType, data: block.data, label: labels[index] ?? '' }]
      : [],
  );
}

export function picturesOf(result: ToolResult): Picture[] {
  const labels = labelsOf(result.structuredContent);
  const inContent = pictured(
    (result.content ?? []).filter((block) => block.type === 'image'),
    labels,
  );
  if (inContent.length > 0) return inContent;
  const beside = result._meta?.[PICTURES_META];
  return Array.isArray(beside) ? pictured(beside, labels) : [];
}

export function problemOf(result: ToolResult): string {
  for (const block of result.content ?? []) {
    if (block.text === undefined) continue;
    try {
      const said: unknown = JSON.parse(block.text);
      if (said !== null && typeof said === 'object' && 'message' in said) {
        return typeof said.message === 'string' ? said.message : MESSAGES.failed;
      }
    } catch {
      return block.text;
    }
  }
  return MESSAGES.failed;
}

export const heldText = (result: ToolResult): string => {
  const kinds = (result.content ?? []).map((block) => block.type);
  return kinds.length === 0
    ? `${MESSAGES.none}: it held no content.`
    : `${MESSAGES.none}: it held ${kinds.join(', ')}.`;
};

export function imageBytes(data: string): Uint8Array<ArrayBuffer> {
  const text = atob(data);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

export interface Pictures {
  subscribe(listener: () => void): () => void;
  getState(): PicturesState;
  start(): Promise<void>;
  resized(width: number, height: number): void;
  dispose(): void;
}

export function createPictures(connect: (handlers: BridgeHandlers) => Bridge): Pictures {
  const life = createScope();
  const listeners = new Set<() => void>();
  let state: PicturesState = {
    phase: 'waiting',
    message: MESSAGES.waiting,
    pictures: [],
    context: {},
  };
  const set = (next: Partial<PicturesState>) => {
    if (life.ended) return;
    state = { ...state, ...next };
    for (const listener of [...listeners]) listener();
  };
  const bridge = connect({
    toolResult(result) {
      if (result.isError)
        return set({ phase: 'problem', message: problemOf(result), pictures: [] });
      const pictures = picturesOf(result);
      if (pictures.length === 0) {
        return set({ phase: 'problem', message: heldText(result), pictures: [] });
      }
      set({ phase: 'shown', message: '', pictures });
    },
    toolCancelled() {
      if (state.phase === 'waiting') set({ phase: 'problem', message: MESSAGES.cancelled });
    },
    hostContext(context) {
      set({ context });
    },
    teardown() {
      set({ phase: 'ended', message: '', pictures: [] });
    },
  });
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getState: () => state,
    async start() {
      try {
        const host = await bridge.connect(APP);
        set({ context: host.context });
      } catch {
        set({ phase: 'problem', message: MESSAGES.ended });
      }
    },
    resized(width, height) {
      bridge.sizeChanged(width, height);
    },
    dispose() {
      life.end();
      listeners.clear();
      bridge.close();
    },
  };
}
