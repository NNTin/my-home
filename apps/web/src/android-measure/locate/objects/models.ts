import { ObjectDetector } from '@mediapipe/tasks-vision';
import type { Box, Found } from './types';

export interface Fileset {
  wasmLoaderPath: string;
  wasmBinaryPath: string;
}

export async function createDetector(fileset: Fileset, model: string, delegate: 'CPU' | 'GPU') {
  const made = await ObjectDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: model, delegate },
    runningMode: 'IMAGE',
    scoreThreshold: 0.3,
    maxResults: 12,
  });
  return {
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

export type Detector = Awaited<ReturnType<typeof createDetector>>;
