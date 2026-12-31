import type { ParamValues } from '@my-home/shared';
import { hingedDoorParts } from '../../openings/door';
import { frameOf, framedDimensions, frameSize } from '../../openings/frame';
import { definePiece, type PieceContext } from '../../types';

const swingOf = (ctx: PieceContext) => (ctx.outside === -1 ? 1 : -1);

const frameShift = (values: ParamValues, ctx: PieceContext) =>
  values.frameAt === 'inside'
    ? (swingOf(ctx) * (ctx.wallDepth - frameSize(ctx, frameOf(values)).depth)) / 2
    : 0;

export default definePiece({
  id: 'door.exterior',
  parts: (values, ctx) => {
    const dz = frameShift(values, ctx);
    return hingedDoorParts(values, ctx, swingOf(ctx)).map((part) => ({
      ...part,
      center: [part.center[0], part.center[1], part.center[2] + dz],
    }));
  },
  dimensions: (values, ctx) => {
    const dz = frameShift(values, ctx);
    return framedDimensions(values, ctx).map((line) =>
      line.name === 'Frame width'
        ? {
            ...line,
            from: [line.from[0], line.from[1], line.from[2] + dz],
            to: [line.to[0], line.to[1], line.to[2] + dz],
          }
        : line,
    );
  },
});
