import { EXPOSURE_STOPS, WHITE_BALANCE_KELVIN } from '@my-home/shared';
import { setGraphics } from '../graphics/settings';
import { SkSlider } from '../hud/SkSlider';
import { Group, Segments, Switch, type Props } from './GraphicsFields';

export const stopsText = (stops: number): string =>
  stops > 0 ? `+${stops} EV` : stops < 0 ? `−${-stops} EV` : '0 EV';

export const kelvinText = (kelvin: number): string =>
  kelvin > WHITE_BALANCE_KELVIN.neutral
    ? `${kelvin} K, warmer`
    : kelvin < WHITE_BALANCE_KELVIN.neutral
      ? `${kelvin} K, cooler`
      : `${kelvin} K, neutral`;

export function ColourSettings(props: Props) {
  const { exposure, whiteBalance } = props.graphics;
  return (
    <Group legend="Colour">
      <Segments
        {...props}
        option="toneMapping"
        label="Tone mapping"
        choices={[
          ['neutral', 'Neutral'],
          ['agx', 'AgX'],
          ['aces', 'ACES'],
        ]}
      />
      <SkSlider
        label="Exposure"
        unit=" EV"
        text={stopsText}
        value={exposure}
        min={EXPOSURE_STOPS.min}
        max={EXPOSURE_STOPS.max}
        step={0.25}
        onChange={(stops) => setGraphics('exposure', stops)}
      />
      <SkSlider
        label="White balance"
        unit=" K"
        text={kelvinText}
        value={whiteBalance}
        min={WHITE_BALANCE_KELVIN.min}
        max={WHITE_BALANCE_KELVIN.max}
        step={100}
        onChange={(kelvin) => setGraphics('whiteBalance', kelvin)}
      />
      <Segments
        {...props}
        option="contrast"
        label="Contrast"
        choices={[
          ['off', 'Off'],
          ['low', 'Low'],
          ['medium', 'Medium'],
          ['high', 'High'],
        ]}
      />
      <Switch
        {...props}
        option="dither"
        label="Dithering"
        tip="A fine fixed pattern over the picture, so dark gradients on the walls do not show bands"
      />
    </Group>
  );
}
