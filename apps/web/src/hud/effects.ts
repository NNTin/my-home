import { afterEffects } from '../loading/loading';
import { latestWins } from '../scope/scope';
import { sakuga } from './sakuga';
import {
  graphicsNow,
  resetGraphics,
  setGraphics,
  useGraphics,
  type Graphics,
} from '../graphics/settings';

const FLIP_MS = 1500;
const choices = latestWins();

export const calmWanted = ({ effects, motion }: Pick<Graphics, 'effects' | 'motion'>): boolean =>
  !effects || motion === 'calm';

export function applyEffectsSetting(): void {
  const fx = sakuga();
  if (fx && calmWanted(graphicsNow(false))) fx.calm = true;
}

export function resetGraphicsSettings(): void {
  choices.start();
  resetGraphics();
  const fx = sakuga();
  if (fx) fx.calm = calmWanted(graphicsNow(false));
}

export function useEffectsSetting(): [boolean, (on: boolean) => void] {
  const { effects, motion } = useGraphics(false);
  const set = (next: boolean) => {
    setGraphics('effects', next);
    const fx = sakuga();
    const choice = choices.start();
    if (!fx) return;
    if (next) fx.calm = motion === 'calm';
    else
      choice.onEnd(
        afterEffects(FLIP_MS, () => {
          fx.calm = true;
        }),
      );
  };
  return [effects, set];
}

export function useMotionSetting(): [Graphics['motion'], (motion: Graphics['motion']) => void] {
  const { effects, motion } = useGraphics(false);
  const set = (next: Graphics['motion']) => {
    setGraphics('motion', next);
    const fx = sakuga();
    if (fx) fx.calm = calmWanted({ effects, motion: next });
  };
  return [motion, set];
}
