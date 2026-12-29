import { PRESETS } from '@my-home/shared';
import { customised, setPreset, shownPreset } from '../graphics/settings';
import { devicePreset, PRESET_LABEL } from '../graphics/presets';
import { SkSegmented } from '../hud/SkSegmented';
import { Group, type Props } from './GraphicsFields';
import { Tipped } from '../info-tips/InfoTip';

export function PresetSettings({ graphics, phone }: Props) {
  const shown = shownPreset(graphics);
  const differ = customised(graphics).length;
  const base = PRESET_LABEL[graphics.preset];
  return (
    <Group legend="Preset">
      <Tipped id="preset">
        <SkSegmented
          label="Preset"
          size={phone ? 'compact' : undefined}
          value={shown}
          options={[
            ...PRESETS.map((preset) => ({ value: preset, label: PRESET_LABEL[preset] })),
            { value: 'custom' as const, label: 'Custom', disabled: true },
          ]}
          onChange={(picked) => {
            const preset = PRESETS.find((p) => p === picked);
            if (preset) setPreset(preset);
          }}
        />
      </Tipped>
      <p className="note">
        {differ > 0
          ? `${differ} ${differ === 1 ? 'option differs' : 'options differ'} from ${base}.`
          : `${PRESET_LABEL[devicePreset(phone)]} is this device’s default.`}
      </p>
    </Group>
  );
}
