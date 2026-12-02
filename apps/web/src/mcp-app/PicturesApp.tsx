import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { inScope } from '../scope/scope';
import { imageBytes, type Picture, type Pictures } from './pictures';

export type Decode = (picture: Picture) => Promise<ImageBitmap>;

const decodeBytes: Decode = (picture) =>
  createImageBitmap(new Blob([imageBytes(picture.data)], { type: picture.mimeType }));

function Shot({ picture, decode }: { picture: Picture; decode: Decode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState<'drawing' | 'drawn' | 'failed'>('drawing');
  useEffect(
    () =>
      inScope((scope) => {
        void (async () => {
          let bitmap: ImageBitmap;
          try {
            bitmap = await decode(picture);
          } catch {
            if (!scope.ended) setDrawn('failed');
            return;
          }
          const element = canvas.current;
          if (scope.ended || !element) return bitmap.close();
          element.width = bitmap.width;
          element.height = bitmap.height;
          element.getContext('2d')?.drawImage(bitmap, 0, 0);
          bitmap.close();
          setDrawn('drawn');
        })();
      }),
    [picture, decode],
  );
  return (
    <figure className="mcp-shot">
      <canvas ref={canvas} data-shot={drawn} role="img" aria-label={picture.label} />
      {drawn === 'failed' && <p role="status">This picture could not be shown.</p>}
      {picture.label !== '' && <figcaption>{picture.label}</figcaption>}
    </figure>
  );
}

export function PicturesApp({
  pictures,
  decode = decodeBytes,
}: {
  pictures: Pictures;
  decode?: Decode;
}) {
  const state = useSyncExternalStore(pictures.subscribe, pictures.getState);
  const root = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      inScope((scope) => {
        const element = root.current;
        if (!element || typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(() =>
          pictures.resized(Math.ceil(element.offsetWidth), Math.ceil(element.offsetHeight)),
        );
        observer.observe(element);
        scope.onEnd(() => observer.disconnect());
      }),
    [pictures],
  );
  return (
    <div
      ref={root}
      className="mcp-view mcp-shots"
      data-view="pictures"
      data-phase={state.phase}
      data-theme={state.context.theme ?? 'light'}
    >
      {state.pictures.map((picture, index) => (
        <Shot key={`${index}:${picture.data.length}`} picture={picture} decode={decode} />
      ))}
      {state.message !== '' && (
        <p className="mcp-status" role="status">
          {state.message}
        </p>
      )}
    </div>
  );
}
