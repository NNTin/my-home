import type { CatalogType } from '@my-home/shared';
import { useState } from 'react';
import { useThumbnail } from './thumbnails';

export function TypeThumbnail({ type }: { type: CatalogType }) {
  const [element, setElement] = useState<HTMLSpanElement | null>(null);
  const thumbnail = useThumbnail(type, element);
  return (
    <span ref={setElement} className="type-thumb" aria-hidden="true">
      {thumbnail && <img src={thumbnail} alt="" width={256} height={256} />}
    </span>
  );
}
