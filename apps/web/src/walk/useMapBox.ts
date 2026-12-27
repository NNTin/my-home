import { useLayoutEffect, useState } from 'react';
import type { Vec2 } from '../geom/types';
import { useHost } from '../hud/useElement';
import { MAP_SIZE, mapBox } from './minimap';

export function useMapBox(large: boolean): [Vec2, (area: HTMLElement | null) => void] {
  const [area, setArea] = useHost<HTMLElement>();
  const [aspect, setAspect] = useState(1);
  useLayoutEffect(() => {
    if (!area) return;
    const measure = () => {
      const { width, height } = area.getBoundingClientRect();
      if (width > 0 && height > 0) setAspect(width / height);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => observer.disconnect();
  }, [area]);
  return [large ? mapBox(aspect) : [MAP_SIZE, MAP_SIZE], setArea];
}
