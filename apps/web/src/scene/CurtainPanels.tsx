import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useState } from 'react';
import type { ParamValues } from '@my-home/shared';
import { pieces } from '../catalog/registry';
import type { Part, PartState, PieceContext } from '../catalog/types';
import { useCurtainTarget, type CurtainOf } from '../curtains/curtainState';
import { sakuga } from '../hud/sakuga';
import { publisher } from '../published/states';
import type { FrameGovernor } from '../quality/governor';
import { useFrameControl } from './frameControl';
import { PartsMesh } from './PartsMesh';

export const CURTAIN_SPRING = 12;
const LONGEST_STEP = 0.05;
const NEAR = 5e-3;
const SLOW = 5e-2;

const calmMotion = () =>
  sakuga()?.calm === true ||
  (typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches);

export interface Spring {
  at: number;
  speed: number;
}

export function springTo(from: Spring, target: number, seconds: number): Spring {
  const w = CURTAIN_SPRING;
  const off = from.at - target;
  const lift = from.speed + w * off;
  const fade = Math.exp(-w * seconds);
  const at = target + (off + lift * seconds) * fade;
  const speed = (from.speed - w * lift * seconds) * fade;
  return Math.abs(at - target) < NEAR && Math.abs(speed) < SLOW
    ? { at: target, speed: 0 }
    : { at, speed };
}

const shownPanels = new Set<string>();
const movingPanels = new Set<string>();
const published = publisher('curtains');

function tell(governor: FrameGovernor | undefined) {
  governor?.setMoving('curtains', movingPanels.size > 0);
  if (shownPanels.size) published.set(movingPanels.size ? 'moving' : 'still');
  else published.clear();
}

export interface CurtainUse {
  typeId: string;
  values: ParamValues;
  context: PieceContext;
}

export const isCurtainPanel = (part: Part): boolean =>
  part.role === 'curtain' && part.shape === 'sheet';

export const curtainPanels = ({ typeId, values, context }: CurtainUse, closed: number): Part[] =>
  (pieces.get(typeId)?.parts({ ...values, curtainClosed: closed }, context) ?? []).filter(
    isCurtainPanel,
  );

export function CurtainPanels({
  curtain,
  use,
  state,
}: {
  curtain: CurtainOf;
  use: CurtainUse;
  state?: PartState | undefined;
}) {
  const target = useCurtainTarget(curtain) ?? { closed: curtain.closed, motion: 'spring' };
  const frame = useFrameControl();
  const governor = frame?.governor;
  const invalidate = useThree((s) => s.invalidate);
  const [spring, setSpring] = useState<Spring>({ at: target.closed, speed: 0 });
  const goal = target.closed;
  const jump = target.motion === 'follow' || calmMotion();
  if (jump && spring.at !== goal) setSpring({ at: goal, speed: 0 });
  useFrame((_, delta) => {
    if (spring.at !== goal) setSpring(springTo(spring, goal, Math.min(delta, LONGEST_STEP)));
  });
  const shown = spring.at;
  const moving = shown !== goal;
  const { id } = curtain;
  useEffect(() => {
    shownPanels.add(id);
    tell(governor);
    return () => {
      shownPanels.delete(id);
      movingPanels.delete(id);
      tell(governor);
    };
  }, [id, governor]);
  useEffect(() => {
    if (moving === movingPanels.has(id)) return;
    if (moving) movingPanels.add(id);
    else movingPanels.delete(id);
    tell(governor);
  }, [id, moving, governor]);
  useEffect(() => {
    if (moving) invalidate();
  }, [moving, goal, invalidate]);
  const parts = useMemo(() => curtainPanels(use, shown), [use, shown]);
  useEffect(() => {
    frame?.castersChanged();
    invalidate();
  }, [frame, invalidate, parts]);
  return <PartsMesh parts={parts} {...(state && { state })} />;
}
