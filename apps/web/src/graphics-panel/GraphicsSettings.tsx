import { useSyncExternalStore } from 'react';
import { BACKDROPS } from '@my-home/shared';
import { clearGraphics, gpuAtLoad, setGraphics, useGraphics } from '../graphics/settings';
import { SkButton } from '../hud/SkButton';
import { SkField } from '../hud/SkField';
import { SkSegmented } from '../hud/SkSegmented';
import { SkSlider } from '../hud/SkSlider';
import { SkToggle } from '../hud/SkToggle';
import { resetGraphicsSettings, useMotionSetting } from '../hud/effects';
import { clockText } from '../lighting/sceneTime';
import { LAPSE_RATES, setLapse, stopLapse, useLapse } from '../lighting/timeLapse';
import { nativePort } from '../native/port';
import { setPerfShown, usePerfShown } from '../quality/perfSwitch';
import type { Quality } from '../quality/setting';
import { InfoTip, Tipped } from '../info-tips/InfoTip';
import { EffectsSwitch, QualityControl } from '../overlay/QualityControl';
import { ColourSettings } from './ColourSettings';
import { Group, Pick, Segments, Switch, type Props } from './GraphicsFields';
import { PresetSettings } from './PresetSettings';
import { RenderSettings } from './RenderSettings';

export const GRAPHICS_TABS = ['rendering', 'lighting', 'environment', 'advanced'] as const;
export type GraphicsTabId = (typeof GRAPHICS_TABS)[number];

function GraphicsCard(props: Props) {
  return (
    <Group legend="Graphics card">
      <Segments
        {...props}
        option="gpu"
        label="Graphics card"
        choices={[
          ['auto', 'Auto'],
          ['performance', 'Performance'],
          ['battery', 'Battery saver'],
        ]}
      />
      <p className="note">
        The browser draws on the graphics card and takes this as a hint; it applies after a reload.
      </p>
      {props.graphics.gpu !== gpuAtLoad() && (
        <div className="buttons">
          <SkButton size="compact" onClick={() => window.location.reload()}>
            Reload
          </SkButton>
        </div>
      )}
    </Group>
  );
}

function Rendering({ quality, onQuality, ...props }: Props & TabProps) {
  return (
    <>
      <PresetSettings {...props} />
      <GraphicsCard {...props} />
      <QualityControl quality={quality} onChange={onQuality} phone={props.phone} />
      <Group legend="Picture">
        <Pick
          {...props}
          option="pixelRatio"
          label="Resolution"
          choices={[
            ['1', '1× pixels'],
            ['1.5', '1.5× pixels'],
            ['2', '2× pixels'],
            ['screen', 'The screen’s'],
          ]}
        />
        <Pick
          {...props}
          option="renderScale"
          label="Render scale"
          choices={[
            [1, '100 %'],
            [0.75, '75 %'],
            [0.5, '50 %'],
          ]}
        />
        <Segments
          {...props}
          option="antialiasing"
          label="Anti-aliasing"
          choices={[
            ['supersampled', 'Super'],
            ['best', 'Best'],
            ['fxaa', 'FXAA'],
            ['off', 'Off'],
          ]}
        />
      </Group>
      <ColourSettings {...props} />
      <RenderSettings {...props} />
    </>
  );
}

function Lighting(props: Props) {
  const baked = props.graphics.lampLight === 'baked';
  return (
    <>
      <Group legend="Lighting">
        <Segments
          {...props}
          option="lampLight"
          label="Lamp light"
          choices={[
            ['dynamic', 'Dynamic'],
            ['baked', 'Baked'],
          ]}
        />
        <Segments
          {...props}
          option="nightAmbient"
          label="Night ambient"
          choices={[
            ['readable', 'Readable'],
            ['subtle', 'Subtle'],
            ['off', 'Off'],
          ]}
        />
        <Switch {...props} option="dynamicLighting" label="Dynamic lighting" disabled={baked} />
        <Pick
          {...props}
          disabled={baked}
          option="lamps"
          label="Lamps lit at once"
          choices={[
            [0, 'None'],
            [2, '2'],
            [6, '6'],
            [12, '12'],
          ]}
        />
        <Switch {...props} option="environmentLight" label="Environment light" />
        <Segments
          {...props}
          option="reflections"
          label="Reflections"
          choices={[
            ['box', 'Room, fitted'],
            ['room', 'Room'],
            ['studio', 'Studio'],
          ]}
        />
        <Segments
          {...props}
          option="indirectLight"
          label="Indirect light"
          choices={[
            ['room', 'Room'],
            ['studio', 'Studio'],
          ]}
        />
        <Segments
          {...props}
          option="ambientOcclusion"
          label="Ambient occlusion"
          choices={[
            ['ultra', 'Ultra'],
            ['high', 'High'],
            ['low', 'Low'],
            ['off', 'Off'],
          ]}
        />
        <Switch {...props} option="tufts" label="Grass tufts" />
        <Switch {...props} option="bloom" label="Bloom" />
        <Switch {...props} option="surfaceNoise" label="Surface variation" />
      </Group>
      <Group legend="Shadows">
        <Switch {...props} option="shadows" label="Shadows" />
        <Pick
          {...props}
          option="sunShadowMap"
          label="Shadow quality"
          choices={[
            [1024, 'Low'],
            [2048, 'Medium'],
            [4096, 'High'],
          ]}
        />
        <Switch {...props} option="softShadows" label="Soft shadows" />
        <Switch {...props} option="contactHardening" label="Contact-hardening shadows" />
        <Pick
          {...props}
          option="shadowLamps"
          label="Lamps with shadows"
          choices={[
            [0, 'None'],
            [1, '1'],
            [2, '2'],
            [3, '3'],
            [4, '4'],
          ]}
        />
      </Group>
    </>
  );
}

const BACKDROP_LABEL = {
  sky: 'Sky',
  'studio-light': 'Studio, light',
  'studio-dark': 'Studio, dark',
};

function SunMode(props: Props) {
  const lapse = useLapse();
  const size = props.phone ? 'compact' : undefined;
  return (
    <>
      <Tipped id="sun">
        <SkSegmented
          label="Sun"
          size={size}
          value={lapse === undefined ? props.graphics.sun : 'lapse'}
          options={[
            { value: 'live', label: 'Real time' },
            { value: 'fixed', label: 'Fixed time' },
            { value: 'lapse', label: 'Time lapse' },
          ]}
          onChange={(next) => {
            if (next === 'lapse') return setLapse(lapse ?? LAPSE_RATES[0]);
            stopLapse();
            setGraphics('sun', next === 'fixed' ? 'fixed' : 'live');
          }}
        />
      </Tipped>
      {lapse !== undefined && (
        <Tipped id="lapse">
          <SkSegmented
            label="Time lapse speed"
            size={size}
            value={String(lapse)}
            options={LAPSE_RATES.map((rate) => ({ value: String(rate), label: `${rate}×` }))}
            onChange={(next) => setLapse(LAPSE_RATES.find((rate) => String(rate) === next))}
          />
        </Tipped>
      )}
    </>
  );
}

function Environment(props: Props) {
  const { backdrop, sun, sunMinute } = props.graphics;
  return (
    <>
      <Group legend="Backdrop">
        <Tipped id="backdrop">
          <label className="field">
            Backdrop{' '}
            <SkField size="compact">
              <select
                value={backdrop ?? ''}
                onChange={(e) => {
                  const found = BACKDROPS.find((b) => b === e.target.value);
                  if (found) setGraphics('backdrop', found);
                  else clearGraphics('backdrop');
                }}
              >
                <option value="">The view’s own</option>
                {BACKDROPS.map((b) => (
                  <option key={b} value={b}>
                    {BACKDROP_LABEL[b]}
                  </option>
                ))}
              </select>
            </SkField>
          </label>
        </Tipped>
      </Group>
      <Group legend="Time and sun">
        <SunMode {...props} />
        {sun === 'fixed' && (
          <Tipped id="sunMinute">
            <SkSlider
              label="Fixed time"
              text={clockText}
              value={sunMinute}
              min={0}
              max={1425}
              step={15}
              onChange={(minute) => setGraphics('sunMinute', minute)}
            />
          </Tipped>
        )}
      </Group>
    </>
  );
}

const insideApp = () => nativePort.state() !== 'absent';

function Advanced(props: Props) {
  const [motion, setMotion] = useMotionSetting();
  const perf = usePerfShown();
  const app = useSyncExternalStore(nativePort.onChange, insideApp);
  return (
    <>
      <Group legend="Performance">
        <Switch {...props} option="stepDown" label="Automatic step-down" />
        <Tipped id="perfReadout">
          <SkToggle
            className="toggle"
            size="compact"
            label="Performance readout"
            checked={perf}
            onChange={setPerfShown}
          />
        </Tipped>
      </Group>
      <Group legend="Motion">
        <EffectsSwitch />
        <Tipped id="motion">
          <SkSegmented
            label="Reduced motion"
            size={props.phone ? 'compact' : undefined}
            value={motion}
            options={[
              { value: 'system', label: 'Follow the system' },
              { value: 'calm', label: 'Always calm' },
            ]}
            onChange={(next) => setMotion(next === 'calm' ? 'calm' : 'system')}
          />
        </Tipped>
      </Group>
      {app && (
        <Group legend="Hand tracking">
          <Segments
            {...props}
            option="handDelegate"
            label="Hand tracking runs on"
            choices={[
              ['GPU', 'Graphics card'],
              ['CPU', 'Processor'],
            ]}
          />
        </Group>
      )}
      <Group legend="Diagnostics">
        <Switch {...props} option="diagnostics" label="Send AR diagnostics" />
        {props.graphics.diagnostics && (
          <Switch {...props} option="diagnosticsFrames" label="Include camera frames" />
        )}
      </Group>
      <div className="buttons">
        <SkButton size="compact" variant="secondary" onClick={resetGraphicsSettings}>
          Reset to defaults
        </SkButton>
        <InfoTip id="reset" />
      </div>
    </>
  );
}

interface TabProps {
  quality: Quality;
  onQuality(quality: Quality): void;
}

export function GraphicsTab({
  tab,
  phone,
  quality,
  onQuality,
}: TabProps & { tab: GraphicsTabId; phone: boolean }) {
  const graphics = useGraphics(phone);
  const props = { graphics, phone };
  if (tab === 'rendering') return <Rendering {...props} quality={quality} onQuality={onQuality} />;
  if (tab === 'lighting') return <Lighting {...props} />;
  if (tab === 'environment') return <Environment {...props} />;
  return <Advanced {...props} />;
}
