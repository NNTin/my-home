import { useEffect, useRef, type RefObject } from 'react';

export function useCurrent<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}
