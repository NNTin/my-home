import { useEffect, useState } from 'react';
import { inScope } from '../scope/scope';
import { catalogApi } from '../api';

export type Usage =
  | { status: 'loading' }
  | { status: 'ready'; counts: Readonly<Record<string, number>> }
  | { status: 'error' };

export function useUsage(): Usage {
  const [usage, setUsage] = useState<Usage>({ status: 'loading' });
  useEffect(
    () =>
      inScope(async (scope) => {
        try {
          const { counts } = await catalogApi.usage(scope.signal);
          if (!scope.ended) setUsage({ status: 'ready', counts });
        } catch {
          if (!scope.ended) setUsage({ status: 'error' });
        }
      }),
    [],
  );
  return usage;
}
