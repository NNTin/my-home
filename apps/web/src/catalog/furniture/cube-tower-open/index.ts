import { definePiece } from '../../types';
import { furnitureDimensions } from '../size';
import { cubeTower, NO_INSERTS } from '../work-room';

export default definePiece({
  id: 'furniture.cube-tower-open',
  parts: (values) => cubeTower(values, NO_INSERTS),
  dimensions: furnitureDimensions,
});
