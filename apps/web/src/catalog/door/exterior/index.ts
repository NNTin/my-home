import type { ParamValues } from '@my-home/shared';
import type { Vec3 } from '../../../geom/types';
import { hingedDoorParts } from '../../openings/door';
import { frameOf, framedDimensions, frameSize } from '../../openings/frame';
import { definePiece, type PieceContext } from '../../types';

const swingOf = (ctx: PieceContext) => (ctx.outside === -1 ? 1 : -1);

const mover = (values: ParamValues, ctx: PieceContext) => {
  const dz =
    values.frameAt === 'inside'
      ? (swingOf(ctx) * (ctx.wallDepth - frameSize(ctx, frameOf(values)).depth)) / 2
      : 0;
  return ([x, y, z]: Vec3): Vec3 => [x, y, z + dz];
};

export default definePiece({
  id: 'door.exterior',
  parts: (values, ctx) => {
    const move = mover(values, ctx);
    return hingedDoorParts(values, ctx, swingOf(ctx)).map((part) => ({
      ...part,
      center: move(part.center),
    }));
  },
  dimensions: (values, ctx) => {
    const move = mover(values, ctx);
    return framedDimensions(values, ctx).map((line) =>
      line.name === 'Frame width' ? { ...line, from: move(line.from), to: move(line.to) } : line,
    );
  },
});
