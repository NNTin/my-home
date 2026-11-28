import { windowDimensions, windowParts } from '../../openings/window';
import { definePiece } from '../../types';

export default definePiece({
  id: 'window.tilt-turn',
  parts: (values, ctx) => windowParts('window.tilt-turn', values, ctx),
  dimensions: (values, ctx) => windowDimensions('window.tilt-turn', values, ctx),
});
