import { SkButton } from '../hud/SkButton';
import { SkToggle } from '../hud/SkToggle';

export interface RoomInfo {
  name: string;
  levelName: string;
  apartmentName?: string | undefined;
  onFocus(): void;
  lights?: { on: boolean; onChange(on: boolean): void } | undefined;
}

export function RoomChip({ room }: { room: RoomInfo }) {
  return (
    <div className="selection room-chip" aria-label="Selected room">
      <p>
        <strong>{room.name}</strong> ({room.levelName}
        {room.apartmentName ? ` · ${room.apartmentName}` : ''})
      </p>
      <div className="buttons">
        <SkButton size="compact" variant="secondary" onClick={room.onFocus}>
          Focus room
        </SkButton>
        {room.lights && (
          <SkToggle
            className="toggle"
            size="compact"
            label="Lights"
            checked={room.lights.on}
            onChange={room.lights.onChange}
          >
            Lights
          </SkToggle>
        )}
      </div>
    </div>
  );
}
