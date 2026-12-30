import { cubeInserts } from '@my-home/shared';
import { definePiece } from '../../types';
import { furnitureDimensions } from '../size';
import { cubeTower } from '../work-room';

export default definePiece({
  id: 'furniture.cube-tower-doors',
  parts: (values) => cubeTower(values, cubeInserts(values)),
  dimensions: furnitureDimensions,
});
