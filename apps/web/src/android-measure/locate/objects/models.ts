import { ImageEmbedder, InteractiveSegmenterLegacy, ObjectDetector } from '@mediapipe/tasks-vision';
import { shareAbove } from './pixels';
import { message, type Box, type Found } from './types';

export interface Fileset {
  wasmLoaderPath: string;
  wasmBinaryPath: string;
}

type Delegate = 'GPU' | 'CPU';

async function onGpuOrCpu<T>(make: (delegate: Delegate) => Promise<T>) {
  try {
    return { made: await make('GPU'), how: 'GPU' };
  } catch (gpu) {
    return { made: await make('CPU'), how: `CPU (GPU: ${message(gpu)})` };
  }
}

export async function createDetector(fileset: Fileset, model: string) {
  const { made, how } = await onGpuOrCpu((delegate) =>
    ObjectDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: model, delegate },
      runningMode: 'IMAGE',
      scoreThreshold: 0.3,
      maxResults: 12,
    }),
  );
  return {
    how,
    detect(image: ImageData): Found[] {
      return made.detect(image).detections.flatMap(({ categories, boundingBox }) => {
        const [best] = categories;
        if (!best || !boundingBox) return [];
        const box: Box = [
          boundingBox.originX / image.width,
          boundingBox.originY / image.height,
          boundingBox.width / image.width,
          boundingBox.height / image.height,
        ];
        return [{ name: best.categoryName, score: best.score, box }];
      });
    },
    close: () => made.close(),
  };
}

export async function createSegmenter(fileset: Fileset, model: string) {
  const { made, how } = await onGpuOrCpu((delegate) =>
    InteractiveSegmenterLegacy.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: model, delegate },
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    }),
  );
  return {
    how,
    coverage(image: ImageData, [x, y, width, height]: Box): number | null {
      const shares: number[] = [];
      made.segment(image, { keypoint: { x: x + width / 2, y: y + height / 2 } }, (result) => {
        const mask = result.confidenceMasks?.at(-1);
        if (mask) shares.push(shareAbove(mask.getAsFloat32Array(), 0.5));
      });
      return shares[0] ?? null;
    },
    close: () => made.close(),
  };
}

export async function createEmbedder(fileset: Fileset, model: string) {
  const { made, how } = await onGpuOrCpu((delegate) =>
    ImageEmbedder.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: model, delegate },
      l2Normalize: true,
    }),
  );
  return {
    how,
    dimensions: (image: ImageData): number =>
      made.embed(image).embeddings[0]?.floatEmbedding?.length ?? 0,
    close: () => made.close(),
  };
}

export type Detector = Awaited<ReturnType<typeof createDetector>>;
export type Segmenter = Awaited<ReturnType<typeof createSegmenter>>;
export type Embedder = Awaited<ReturnType<typeof createEmbedder>>;
