import { useEffect, useState } from 'react';
import { setGraphics } from '../graphics/settings';
import { SkSlider } from '../hud/SkSlider';
import { inScope } from '../scope/scope';
import { NO_RENDER, renderSupport, type RenderSupport } from '../graphics/renderSupport';
import { Group, Pick, type Props } from './GraphicsFields';
import { Tipped } from '../info-tips/InfoTip';

let asked: Promise<RenderSupport> | undefined;

const supportOnce = () => (asked ??= renderSupport());

export function RenderSettings({
  support = supportOnce,
  ...props
}: Props & { support?: () => Promise<RenderSupport> }) {
  const [answer, setAnswer] = useState<RenderSupport | undefined>(props.phone ? 'none' : undefined);
  useEffect(
    () =>
      inScope(async (scope) => {
        if (props.phone) return;
        const found = await support();
        if (!scope.ended) setAnswer(found);
      }),
    [props.phone, support],
  );
  const legend = 'Render mode (path tracing)';
  if (answer === undefined) return null;
  if (answer !== 'ok')
    return (
      <Group legend={legend}>
        <p className="note">{NO_RENDER}.</p>
      </Group>
    );
  const { renderBounces } = props.graphics;
  return (
    <Group legend={legend}>
      <Pick
        {...props}
        option="renderSamples"
        label="Samples a pixel"
        choices={[
          [64, '64'],
          [128, '128'],
          [256, '256'],
          [512, '512'],
          [1024, '1024'],
        ]}
      />
      <Tipped id="renderBounces">
        <SkSlider
          label="Bounces"
          value={renderBounces}
          min={2}
          max={12}
          step={1}
          onChange={(bounces) => setGraphics('renderBounces', bounces)}
        />
      </Tipped>
      <Pick
        {...props}
        option="denoiser"
        label="Denoiser"
        choices={[
          ['small', 'Small weights'],
          ['default', 'Default weights'],
          ['off', 'Off'],
        ]}
      />
      <Pick
        {...props}
        option="renderWidth"
        label="Largest width"
        choices={[
          [1280, '1280 px'],
          [1920, '1920 px'],
          [2560, '2560 px'],
        ]}
      />
    </Group>
  );
}
