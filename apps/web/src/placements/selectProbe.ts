import { useEffect } from 'react';

export interface SelectDriver {
  piece(id: string): void;
}

declare global {
  interface Window {
    __myHomeSelect?: SelectDriver;
  }
}

const probed = () => new URLSearchParams(window.location.search).get('perf') === '1';

export function useSelectProbe(select: (id: string) => void): void {
  useEffect(() => {
    if (!probed()) return;
    window.__myHomeSelect = { piece: select };
    return () => {
      delete window.__myHomeSelect;
    };
  }, [select]);
}
