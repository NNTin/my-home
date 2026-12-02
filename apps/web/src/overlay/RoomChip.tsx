import { SkButton } from '../hud/SkButton';

export interface RoomInfo {
  name: string;
  levelName: string;
  apartmentName?: string | undefined;
  onFocus(): void;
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
      </div>
    </div>
  );
}
