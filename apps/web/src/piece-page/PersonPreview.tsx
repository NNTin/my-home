import { Vector3 } from 'three';
import { ActorPreview, type PreviewStage } from './ActorPreview';
import type { PreviewProps } from './ClipPlayground';

const PERSON: PreviewStage = {
  name: 'person-preview',
  view: new Vector3(-0.55, 0.3, -1).normalize(),
  bounds: { min: [-0.4, 0, -0.5], max: [0.4, 1.8, 0.4] },
  camera: [-1.6, 1.6, -2.9],
  shadow: 1.4,
  minDistance: 0.5,
};

export function PersonPreview(props: PreviewProps) {
  return <ActorPreview stage={PERSON} {...props} />;
}
