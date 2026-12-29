import { useState, type PointerEvent, type ReactNode } from 'react';
import poses from '../../info-tips/poses.json';
import { SkSlider } from '../hud/SkSlider';
import { SkToggle } from '../hud/SkToggle';
import { SkTooltip } from '../hud/SkTooltip';
import { useMediaQuery } from '../hud/useLayoutMode';
import { controlById, type Control } from './controls';
import { tipText } from './tips';
import './info-tips.css';

export const LARGE_SCREEN = '(min-width: 1000px) and (min-height: 700px)';

export const imageUrl = (control: string, side: 'off' | 'on'): string =>
  `/info-tips/${control}.${side}.webp`;

const poseOf = (id: string) => poses.poses.find((p) => p.control === id);

function Picture({
  control,
  side,
  label,
}: {
  control: Control;
  side: 'off' | 'on';
  label: string;
}) {
  return (
    <img
      src={imageUrl(control.id, side)}
      alt={`${control.label}: ${label}`}
      width={poses.image.width}
      height={poses.image.height}
      decoding="async"
      draggable={false}
    />
  );
}

function Wipe({ control, off, on }: { control: Control; off: string; on: string }) {
  const [split, setSplit] = useState(50);
  const follow = (event: PointerEvent<HTMLDivElement>) => {
    if (event.type === 'pointerdown') event.currentTarget.setPointerCapture(event.pointerId);
    else if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const box = event.currentTarget.getBoundingClientRect();
    setSplit(
      Math.round(Math.min(100, Math.max(0, ((event.clientX - box.left) / box.width) * 100))),
    );
  };
  return (
    <>
      <div
        className="info-wipe"
        style={{ ['--split' as string]: `${split}%` }}
        onPointerDown={follow}
        onPointerMove={follow}
      >
        <Picture control={control} side="on" label={on} />
        <div className="info-wipe-off">
          <Picture control={control} side="off" label={off} />
        </div>
        <span className="info-wipe-line" aria-hidden="true" />
        <span className="info-caption info-caption-off">{off}</span>
        <span className="info-caption info-caption-on">{on}</span>
      </div>
      <SkSlider
        label={`Split, ${off} on the left`}
        value={split}
        min={0}
        max={100}
        step={1}
        unit=" %"
        onInput={setSplit}
      />
    </>
  );
}

export function Comparison({ control }: { control: Control }) {
  const pose = poseOf(control.id);
  const large = useMediaQuery(LARGE_SCREEN);
  const [wipe, setWipe] = useState(false);
  if (!pose) return null;
  const { off, on } = pose;
  return (
    <div className="info-compare">
      {wipe && large ? (
        <Wipe control={control} off={off.label} on={on.label} />
      ) : (
        <div className="info-pair">
          {(['off', 'on'] as const).map((side) => (
            <figure key={side}>
              <Picture control={control} side={side} label={pose[side].label} />
              <figcaption>{pose[side].label}</figcaption>
            </figure>
          ))}
        </div>
      )}
      {large && (
        <SkToggle size="compact" label="Split wipe" checked={wipe} onChange={setWipe}>
          Split wipe
        </SkToggle>
      )}
    </div>
  );
}

export function InfoTip({ id }: { id: string }) {
  const control = controlById(id);
  const [seen, setSeen] = useState(false);
  if (!control) throw new Error(`${id}: no such control (info-tips/controls.ts)`);
  return (
    <SkTooltip
      className="info-tip"
      size="compact"
      wide={control.image}
      label={`About ${control.label}`}
      text={tipText(id)}
      onToggle={(open) => open && setSeen(true)}
    >
      {control.image && seen ? <Comparison control={control} /> : undefined}
    </SkTooltip>
  );
}

export function Tipped({
  id,
  top = false,
  children,
}: {
  id: string;
  top?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={top ? 'tipped tipped-top' : 'tipped'}>
      {children}
      <InfoTip id={id} />
    </div>
  );
}
