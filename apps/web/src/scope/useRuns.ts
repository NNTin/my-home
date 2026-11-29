import { useEffect, useState } from 'react';
import { latestWins, type Runs } from './scope';

export function useRuns(): Runs {
  const [runs] = useState(() => latestWins());
  useEffect(() => {
    if (runs.current.ended) runs.start();
    return () => runs.end();
  }, [runs]);
  return runs;
}
