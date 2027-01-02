import { Vector3 } from 'three';
import { ActorPreview, type PreviewStage } from './ActorPreview';
import type { PreviewProps } from './ClipPlayground';

const PET: PreviewStage = {
  name: 'pet-preview',
  view: new Vector3(-1, 0.38, -1.15).normalize(),
  bounds: { min: [-0.09, 0, -0.26], max: [0.09, 0.36, 0.24] },
  camera: [-0.7, 0.42, -0.85],
  shadow: 0.48,
  minDistance: 0.18,
};

export function PetPreview(props: PreviewProps) {
  return <ActorPreview stage={PET} {...props} />;
}
