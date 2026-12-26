import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import type { HomeScene } from '../builder/buildHome';
import { wholeVisibility, type Visibility } from '../builder/visibility';
import type { FrameGovernor } from '../quality/governor';
import { hudMeasureRequested } from '../routing/hudMeasureRequested';
import { perfMeasureRequested } from '../routing/perfMeasureRequested';

const HudMeasureRig = lazy(async () => ({
  default: (await import('../hud-measure/hud-measure')).MeasureRig,
}));
const HudMeasurePage = lazy(async () => ({
  default: (await import('../hud-measure/hud-measure')).MeasurePage,
}));
const PerfMeasureRig = lazy(async () => ({
  default: (await import('../perf-measure/perf-measure')).MeasureRig,
}));
const PerfMeasurePage = lazy(async () => ({
  default: (await import('../perf-measure/perf-measure')).MeasurePage,
}));

export interface MeasurePages {
  visibility: Visibility | undefined;
  rigs: ReactNode;
  pages: ReactNode;
}

export function useMeasurePages(
  scene: HomeScene,
  asked: Visibility | undefined,
  governor: FrameGovernor,
  walking: boolean,
): MeasurePages {
  const [hud] = useState(() => hudMeasureRequested(window.location.search));
  const [perf] = useState(() => perfMeasureRequested(window.location.search));
  const [whole, setWhole] = useState(false);
  const visibility = useMemo(() => (whole ? wholeVisibility(scene) : asked), [whole, scene, asked]);
  if (!hud && !perf) return { visibility, rigs: null, pages: null };
  return {
    visibility,
    rigs: (
      <Suspense fallback={null}>
        {hud && <HudMeasureRig governor={governor} />}
        {perf && <PerfMeasureRig governor={governor} setWhole={setWhole} />}
      </Suspense>
    ),
    pages: (
      <Suspense fallback={null}>
        {hud && <HudMeasurePage walking={walking} />}
        {perf && <PerfMeasurePage />}
      </Suspense>
    ),
  };
}
