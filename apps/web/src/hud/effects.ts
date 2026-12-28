import { afterEffects } from '../loading/loading';
import { latestWins } from '../scope/scope';
import { sakuga } from './sakuga';
import { graphicsNow, setGraphics, useGraphics } from '../graphics/settings';

const FLIP_MS = 1500;
const choices = latestWins();

export function applyEffectsSetting(): void {
  const fx = sakuga();
  if (fx && !graphicsNow(false).effects) fx.calm = true;
}

export function useEffectsSetting(): [boolean, (on: boolean) => void] {
  const { effects } = useGraphics(false);
  const set = (next: boolean) => {
    setGraphics('effects', next);
    const fx = sakuga();
    const choice = choices.start();
    if (!fx) return;
    if (next) fx.calm = false;
    else
      choice.onEnd(
        afterEffects(FLIP_MS, () => {
          fx.calm = true;
        }),
      );
  };
  return [effects, set];
}
