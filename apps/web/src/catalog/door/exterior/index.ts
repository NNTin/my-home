import { hingedDoorParts } from '../../openings/door';
import { framedDimensions } from '../../openings/frame';
import { definePiece } from '../../types';

export default definePiece({
  id: 'door.exterior',
  parts: (values, ctx) => hingedDoorParts(values, ctx, ctx.outside === -1 ? 1 : -1),
  dimensions: (values, ctx) => framedDimensions(values, ctx),
});
