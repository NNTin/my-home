import { hingedDoorParts } from '../../openings/door';
import { framedDimensions } from '../../openings/frame';
import { definePiece } from '../../types';

export default definePiece({
  id: 'door.interior',
  parts: (values, ctx) => hingedDoorParts(values, ctx, values.swingSide === 'right' ? 1 : -1),
  dimensions: (values, ctx) => framedDimensions(values, ctx),
});
