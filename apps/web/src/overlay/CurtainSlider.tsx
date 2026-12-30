import { curtainStore, useCurtainTarget, type CurtainOf } from '../curtains/curtainState';
import { SkSlider } from '../hud/SkSlider';

export const curtainText = (percent: number) =>
  percent <= 0 ? 'Open' : percent >= 100 ? 'Closed' : `${Math.round(percent)}% closed`;

export function CurtainSlider({ curtain }: { curtain: CurtainOf }) {
  const closed = useCurtainTarget(curtain)?.closed ?? curtain.closed;
  const follow = (percent: number) => void curtainStore.set(curtain, percent / 100, 'follow');
  return (
    <SkSlider
      label="Curtain"
      size="compact"
      className="curtain-slider"
      min={0}
      max={100}
      step={1}
      text={curtainText}
      value={Math.round(closed * 100)}
      onInput={follow}
      onChange={follow}
    />
  );
}
