import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export function useHost<T extends HTMLElement>() {
  return useState<T | null>(null);
}

export function useProperties(host: HTMLElement | null, values: Record<string, unknown>) {
  useLayoutEffect(() => {
    if (!host) return;
    for (const [name, value] of Object.entries(values))
      if (value !== undefined && Reflect.get(host, name) !== value) Reflect.set(host, name, value);
  });
}

type Listeners = Record<string, ((event: Event) => void) | undefined>;

export function useListeners(host: HTMLElement | null, listeners: Listeners) {
  const latest = useRef(listeners);
  useLayoutEffect(() => {
    latest.current = listeners;
  });
  const types = Object.keys(listeners)
    .filter((type) => listeners[type])
    .join(' ');
  useEffect(() => {
    if (!host || !types) return;
    const bound = types.split(' ').map((type) => {
      const listener = (event: Event) => latest.current[type]?.(event);
      host.addEventListener(type, listener);
      return () => host.removeEventListener(type, listener);
    });
    return () => bound.forEach((off) => off());
  }, [host, types]);
}
