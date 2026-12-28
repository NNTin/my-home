import { useState, type ReactNode } from 'react';
import { BACKDROPS, type GraphicsChoice, type GraphicsOption } from '@my-home/shared';
import {
  clearGraphics,
  customised,
  graphicsNow,
  resetGraphics,
  setGraphics,
  useGraphics,
  useStoredGraphics,
  type Graphics,
} from '../graphics/settings';
import { SkButton } from '../hud/SkButton';
import { SkField } from '../hud/SkField';
import { SkSegmented } from '../hud/SkSegmented';
import { SkSlider } from '../hud/SkSlider';
import { SkToggle } from '../hud/SkToggle';
import { useMotionSetting } from '../hud/effects';
import { clockText } from '../lighting/sceneTime';
import { setPerfShown, usePerfShown } from '../quality/perfSwitch';
import type { Quality } from '../quality/setting';
import { EffectsSwitch, QualityControl } from '../overlay/QualityControl';

export const GRAPHICS_TABS = ['rendering', 'lighting', 'environment', 'advanced'] as const;
export type GraphicsTabId = (typeof GRAPHICS_TABS)[number];

type Choices<K extends GraphicsOption> = readonly (readonly [GraphicsChoice[K], string])[];

type Props = { graphics: Graphics; phone: boolean };

function Pick<K extends GraphicsOption>({
  option,
  label,
  choices,
  graphics,
}: Props & { option: K; label: string; choices: Choices<K> }) {
  const shown = graphics[option];
  return (
    <label className="field">
      {label}{' '}
      <SkField size="compact">
        <select
          value={String(shown)}
          onChange={(e) => {
            const found = choices.find(([value]) => String(value) === e.target.value);
            if (found) setGraphics(option, found[0]);
          }}
        >
          {choices.map(([value, text]) => (
            <option key={String(value)} value={String(value)}>
              {text}
            </option>
          ))}
        </select>
      </SkField>
    </label>
  );
}

function Segments<K extends GraphicsOption>({
  option,
  label,
  choices,
  graphics,
  phone,
}: Props & { option: K; label: string; choices: Choices<K> }) {
  return (
    <SkSegmented
      label={label}
      size={phone ? 'compact' : undefined}
      value={String(graphics[option])}
      options={choices.map(([value, text]) => ({ value: String(value), label: text }))}
      onChange={(picked) => {
        const found = choices.find(([value]) => String(value) === picked);
        if (found) setGraphics(option, found[0]);
      }}
    />
  );
}

type Switchable = {
  [K in GraphicsOption]: GraphicsChoice[K] extends boolean ? K : never;
}[GraphicsOption];

function Switch({
  option,
  label,
  tip,
  graphics,
}: Props & { option: Switchable; label: string; tip: string }) {
  return (
    <SkToggle
      className="toggle"
      size="compact"
      label={label}
      title={tip}
      checked={graphics[option]}
      onChange={(on) => setGraphics(option, on)}
    >
      {label}
    </SkToggle>
  );
}

function Group({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="graphics-group">
      <legend>{legend}</legend>
      {children}
    </fieldset>
  );
}

function GraphicsCard(props: Props) {
  const [started] = useState(() => graphicsNow(props.phone).gpu);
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
      {props.graphics.gpu !== started && (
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
  const stored = useStoredGraphics();
  const custom = customised(stored, props.phone).length;
  return (
    <>
      <GraphicsCard {...props} />
      <QualityControl quality={quality} onChange={onQuality} phone={props.phone} />
      {custom > 0 && (
        <p className="note">
          Custom: {custom} {custom === 1 ? 'option differs' : 'options differ'} from this device’s
          defaults.
        </p>
      )}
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
        <Segments
          {...props}
          option="antialiasing"
          label="Anti-aliasing"
          choices={[
            ['best', 'Best'],
            ['fxaa', 'FXAA'],
            ['off', 'Off'],
          ]}
        />
      </Group>
    </>
  );
}

function Lighting(props: Props) {
  return (
    <>
      <Group legend="Lighting">
        <Switch
          {...props}
          option="dynamicLighting"
          label="Dynamic lighting"
          tip="The lamps nearest the view light it, chosen again as the view moves"
        />
        <Pick
          {...props}
          option="lamps"
          label="Lamps lit at once"
          choices={[
            [0, 'None'],
            [2, '2'],
            [6, '6'],
            [12, '12'],
          ]}
        />
        <Switch
          {...props}
          option="environmentLight"
          label="Environment light"
          tip="The soft light of the surroundings on every surface"
        />
        <Segments
          {...props}
          option="ambientOcclusion"
          label="Ambient occlusion"
          choices={[
            ['high', 'High'],
            ['low', 'Low'],
            ['off', 'Off'],
          ]}
        />
        <Switch
          {...props}
          option="tufts"
          label="Grass tufts"
          tip="Tufts of grass on the lawns in beautiful frames"
        />
      </Group>
      <Group legend="Shadows">
        <Switch {...props} option="shadows" label="Shadows" tip="The sun and lamps cast shadows" />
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
        <Switch
          {...props}
          option="softShadows"
          label="Soft shadows"
          tip="The sun’s shadow has soft edges in beautiful frames"
        />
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

function Environment(props: Props) {
  const { backdrop, sun, sunMinute } = props.graphics;
  return (
    <>
      <Group legend="Backdrop">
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
      </Group>
      <Group legend="Time and sun">
        <Segments
          {...props}
          option="sun"
          label="Sun"
          choices={[
            ['live', 'Real time'],
            ['fixed', 'Fixed time'],
          ]}
        />
        {sun === 'fixed' && (
          <SkSlider
            label={`Fixed time, ${clockText(sunMinute)}`}
            value={sunMinute}
            min={0}
            max={1425}
            step={15}
            onChange={(minute) => setGraphics('sunMinute', minute)}
          />
        )}
      </Group>
    </>
  );
}

function Advanced(props: Props) {
  const [motion, setMotion] = useMotionSetting();
  const perf = usePerfShown();
  return (
    <>
      <Group legend="Performance">
        <Switch
          {...props}
          option="stepDown"
          label="Automatic step-down"
          tip="On a slow device the view draws faster frames by itself"
        />
        <SkToggle
          className="toggle"
          size="compact"
          label="Performance readout"
          checked={perf}
          onChange={setPerfShown}
        >
          Performance readout
        </SkToggle>
      </Group>
      <Group legend="Motion">
        <EffectsSwitch />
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
      </Group>
      <div className="buttons">
        <SkButton size="compact" variant="secondary" onClick={resetGraphics}>
          Reset to defaults
        </SkButton>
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
