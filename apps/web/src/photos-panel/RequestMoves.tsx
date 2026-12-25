import { requestMove, type PhotoRequest, type PhotoRequestStatus } from '@my-home/shared';
import { SkButton } from '../hud/SkButton';
import type { Photos } from '../photos/usePhotos';

const MOVES: {
  to: PhotoRequestStatus;
  label: string;
  run: keyof Pick<Photos, 'cancelRequest' | 'reopenRequest'>;
}[] = [
  { to: 'cancelled', label: 'Withdraw', run: 'cancelRequest' },
  { to: 'open', label: 'Reopen', run: 'reopenRequest' },
];

export function RequestMoves({ request, photos }: { request: PhotoRequest; photos: Photos }) {
  return MOVES.filter(({ to }) => requestMove(request, to) === null).map(({ label, run }) => (
    <SkButton
      key={label}
      size="compact"
      variant="secondary"
      onClick={() => void photos[run](request.id)}
    >
      {label}
    </SkButton>
  ));
}
