import { windowDimensions, windowParts } from '../../openings/window';
import { definePiece } from '../../types';

export default definePiece({
  id: 'window.casement',
  parts: (values, ctx) => windowParts('window.casement', values, ctx),
  dimensions: (values, ctx) => windowDimensions('window.casement', values, ctx),
});
