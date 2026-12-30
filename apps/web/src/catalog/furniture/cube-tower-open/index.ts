import { NO_INSERTS } from '@my-home/shared';
import { definePiece } from '../../types';
import { furnitureDimensions } from '../size';
import { cubeTower } from '../work-room';

export default definePiece({
  id: 'furniture.cube-tower-open',
  parts: (values) => cubeTower(values, NO_INSERTS),
  dimensions: furnitureDimensions,
});
