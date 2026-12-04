import { definePiece } from '../../types';
import { furnitureDimensions } from '../size';
import { cubeInserts, cubeTower } from '../work-room';

export default definePiece({
  id: 'furniture.cube-tower-doors',
  parts: (values) => cubeTower(values, cubeInserts(values)),
  dimensions: furnitureDimensions,
});
