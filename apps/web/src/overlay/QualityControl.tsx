import { useEffectsSetting } from '../hud/effects';
import { SkToggle } from '../hud/SkToggle';
import { SkSegmented } from '../hud/SkSegmented';
import { QUALITIES, qualityLabel, type Quality } from '../quality/setting';

export function QualityControl({
  quality,
  onChange,
  phone,
}: {
  quality: Quality;
  onChange(quality: Quality): void;
  phone: boolean;
}) {
  return (
    <fieldset className="quality-control">
      <legend>Quality</legend>
      <SkSegmented
        label="Quality"
        size={phone ? 'compact' : undefined}
        value={quality}
        options={QUALITIES.map((q) => ({ value: q, label: qualityLabel(q, phone) }))}
        onChange={onChange}
      />
    </fieldset>
  );
}

export function EffectsSwitch() {
  const [effects, setEffects] = useEffectsSetting();
  return (
    <SkToggle
      className="toggle"
      size="compact"
      label="Effects"
      checked={effects}
      onChange={setEffects}
    >
      Effects
    </SkToggle>
  );
}
