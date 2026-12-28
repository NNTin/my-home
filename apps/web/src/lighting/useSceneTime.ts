import { useEffect, useMemo, useState } from 'react';
import { inScope } from '../scope/scope';
import { atSceneMinute, homeTime, MINUTE_MS, type SceneTime } from './sceneTime';
import { fixedSunMinute, useGraphics } from '../graphics/settings';

export function useSceneTime() {
  return useSceneTimeAt(fixedSunMinute(useGraphics(false)));
}

export function useSceneTimeAt(fixedMinute: number | undefined) {
  const [live, setLive] = useState(() => homeTime(Date.now()));
  const [override, setOverride] = useState<SceneTime>();
  const fixed = useMemo(
    () =>
      fixedMinute === undefined
        ? undefined
        : atSceneMinute({ day: live.day, minute: 0, offset: live.offset }, fixedMinute),
    [live.day, live.offset, fixedMinute],
  );
  const simulated = override !== undefined || fixed !== undefined;

  useEffect(() => {
    if (override !== undefined) return;
    return inScope((scope) => {
      const tick = () => {
        const now = Date.now();
        const next = homeTime(now);
        setLive((last) =>
          last.day === next.day && last.minute === next.minute && last.offset === next.offset
            ? last
            : next,
        );
        scope.after(MINUTE_MS - (now % MINUTE_MS), tick);
      };
      scope.after(MINUTE_MS - (Date.now() % MINUTE_MS), tick);
    });
  }, [override]);

  return {
    time: override ?? fixed ?? live,
    simulated,
    setMinute: (minute: number) => {
      setOverride((previous) => {
        const time = previous ?? fixed ?? homeTime(Date.now());
        return minute === time.minute ? previous : atSceneMinute(time, minute);
      });
    },
    reset: () => {
      setLive(homeTime(Date.now()));
      setOverride(undefined);
    },
  };
}

export function useHeldSceneTime(
  time: SceneTime | undefined,
  simulated: boolean,
  on: boolean,
): SceneTime | undefined {
  const [held, setHeld] = useState({ time, simulated, on });
  if (held.on !== on || held.simulated !== simulated || (simulated && held.time !== time)) {
    const next = { time, simulated, on };
    setHeld(next);
    return next.time;
  }
  return held.time;
}
