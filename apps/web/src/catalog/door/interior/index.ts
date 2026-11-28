import { frameOf, frameParts, framedDimensions } from '../../openings/frame';
import { definePiece } from '../../types';

export default definePiece({
  id: 'door.interior',
  parts: (values, ctx) => frameParts(ctx, frameOf(values)),
  dimensions: (values, ctx) => framedDimensions(values, ctx),
});
