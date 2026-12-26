import {
  AnimationClip,
  Bone,
  BoxGeometry,
  Float32BufferAttribute,
  Group,
  MeshStandardMaterial,
  Quaternion,
  QuaternionKeyframeTrack,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
} from 'three';
import type { ModelRow } from '../models/assets';
import type { LoadedModel } from '../models/instance';

export const testRow: ModelRow = {
  file: 'test.glb',
  kind: 'pet',
  name: 'Test',
  bytes: 1000,
  poses: {
    stand: { triangles: 12, size: [0.1, 0.3, 0.4] },
    sit: { triangles: 12, size: [0.2, 0.4, 0.3] },
  },
  clips: {
    idle: { pose: 'stand', loop: true, seconds: 2 },
    walk: { pose: 'stand', loop: true, seconds: 1, strideMetres: 0.5 },
  },
  states: {
    idle: { pose: 'stand', clip: 'idle' },
    walk: { pose: 'stand', clip: 'walk' },
    sit: { pose: 'sit' },
  },
  collision: { radius: 0.12, height: 0.33 },
};

function pose(name: string, material: MeshStandardMaterial) {
  const geometry = new BoxGeometry(0.1, 0.3, 0.4);
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(new Array(count * 4).fill(0), 4));
  geometry.setAttribute(
    'skinWeight',
    new Float32BufferAttribute(
      Array.from({ length: count * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)),
      4,
    ),
  );
  const mesh = new SkinnedMesh(geometry, material);
  mesh.name = `pose_${name}`;
  const bone = new Bone();
  bone.name = `rig_${name}_body`;
  const rig = new Group();
  rig.name = `rig_${name}_root`;
  rig.add(bone);
  mesh.bind(new Skeleton([bone]));
  return [mesh, rig] as const;
}

const turn = (name: string, seconds: number, angle: number) =>
  new AnimationClip(name, seconds, [
    new QuaternionKeyframeTrack(
      'rig_stand_body.quaternion',
      [0, seconds / 2, seconds],
      [
        ...new Quaternion().toArray(),
        ...new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), angle).toArray(),
        ...new Quaternion().toArray(),
      ],
    ),
  ]);

export function testModel(): LoadedModel {
  const material = new MeshStandardMaterial();
  const scene = new Group();
  scene.add(...pose('stand', material), ...pose('sit', material));
  return { row: testRow, scene, material, clips: [turn('idle', 2, 0.2), turn('walk', 1, 0.6)] };
}

export function idleAtOnce(stub: (name: string, value: unknown) => void): void {
  stub('requestIdleCallback', (run: () => void) => {
    run();
    return 0;
  });
  stub('cancelIdleCallback', () => undefined);
}
