import { initUNetFromBuffer } from 'oidn-webgpu';
import defaultWeights from './weights/oidn-default.tza?url';
import smallWeights from './weights/oidn-small.tza?url';
import { chunkLoaded } from '../published/states';

chunkLoaded('render-denoise');

export { initUNetFromBuffer };

export const WEIGHTS = { small: smallWeights, default: defaultWeights } as const;
