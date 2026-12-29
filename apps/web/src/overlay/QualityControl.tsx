import { useEffectsSetting } from '../hud/effects';
import { SkToggle } from '../hud/SkToggle';
import { SkSegmented } from '../hud/SkSegmented';
import { QUALITIES, QUALITY_LABEL, type Quality } from '../quality/setting';
import { Tipped } from '../info-tips/InfoTip';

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
      <Tipped id="quality">
        <SkSegmented
          label="Quality"
          size={phone ? 'compact' : undefined}
          value={quality}
          options={QUALITIES.map((q) => ({ value: q, label: QUALITY_LABEL[q] }))}
          onChange={onChange}
        />
      </Tipped>
    </fieldset>
  );
}

export function EffectsSwitch() {
  const [effects, setEffects] = useEffectsSetting();
  return (
    <Tipped id="effects">
      <SkToggle
        className="toggle"
        size="compact"
        label="Effects"
        checked={effects}
        onChange={setEffects}
      />
    </Tipped>
  );
}
