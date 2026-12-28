import { provideCatalog } from '@my-home/shared';
import { allTypes } from '@my-home/shared/all-types';
import '../catalog-pieces/builders';
import { checkSpots, type SpotsChecker } from './spots-check';
import type { FromSpotsWorker, ToSpotsWorker } from './spots-messages';

provideCatalog(allTypes);

let checker: SpotsChecker | undefined;
const tell = (answer: FromSpotsWorker) => self.postMessage(answer);

function answer(asked: ToSpotsWorker): FromSpotsWorker {
  if (asked.kind === 'check') {
    checker = checkSpots(asked.input);
    return { kind: 'checked', checked: checker.checked };
  }
  return { kind: 'path', id: asked.id, path: checker?.path(asked.from, asked.to) };
}

self.onmessage = ({ data }: MessageEvent<ToSpotsWorker>) => {
  try {
    tell(answer(data));
  } catch (error) {
    tell({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
  }
};
